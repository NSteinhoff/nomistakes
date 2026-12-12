import { basename } from "node:path";
import type {
	ExtensionAPI,
	ExtensionCommandContext,
	SessionEntry,
} from "@earendil-works/pi-coding-agent";
import {
	buildSessionContext,
	SessionManager,
	sessionEntryToContextMessages,
} from "@earendil-works/pi-coding-agent";
import { errorMessage } from "./utils/error-message";
import { lstatOrNull } from "./utils/fs";
import { generateHandoff } from "./utils/handoff";
import { deriveSessionName, flushSessionFile } from "./utils/session";
import { createSnapshot, SNAPSHOT_RESET_EVENT } from "./utils/snapshot";
import {
	createWorktree,
	createWorktreeMetadata,
	exportWorktreePatch,
	getWorktreeState,
	isManagedWorktree,
	updateWorktree,
	WORKTREE_METADATA_TYPE,
} from "./utils/worktree";

const CONTEXT_TYPE = "worktree-prompt";
const STATUS_ID = "worktree";
const TRANSFER_OPTIONS = ["None", "Summary", "All"] as const;

type WorktreeContext =
	| { readonly kind: "none" }
	| {
			readonly kind: "summary";
			readonly title: string;
			readonly prompt: string;
	  }
	| { readonly kind: "all"; readonly branch: readonly SessionEntry[] };

async function selectWorktreeContext(
	ctx: ExtensionCommandContext,
): Promise<WorktreeContext | null> {
	const branch = ctx.sessionManager.getBranch();
	const isConversation = (message: { readonly role: string }): boolean =>
		message.role !== "system";
	const hasHistory = branch.some((entry) =>
		sessionEntryToContextMessages(entry).some(isConversation),
	);
	if (!hasHistory) return { kind: "none" };

	const canSummarize =
		buildSessionContext(branch).messages.some(isConversation);
	const [none, summary, all] = TRANSFER_OPTIONS;
	const choice = await ctx.ui.select(
		"Transfer conversation?",
		canSummarize ? [...TRANSFER_OPTIONS] : [none, all],
	);
	if (choice === none) return { kind: "none" };
	if (choice === all) return { kind: "all", branch };
	if (choice !== summary) return null;

	if (!ctx.model) {
		ctx.ui.notify("No model selected", "error");
		return null;
	}
	const goal = (await ctx.ui.input("Goal for the worktree"))?.trim();
	if (!goal) return null;

	const generated = await generateHandoff(ctx, goal);
	if (generated === null) return null;

	const prompt = await ctx.ui.editor("Edit worktree prompt", generated.prompt);
	return prompt === undefined
		? null
		: { kind: "summary", title: generated.title, prompt: prompt.trim() };
}

async function persistWorktreeParent(
	session: SessionManager,
	file: string,
): Promise<void> {
	if ((await lstatOrNull(file)) !== null) return;

	const leaf = session.getLeafId();
	await flushSessionFile(session, file);
	// Adopt the file before the next append if the parent stays active.
	session.setSessionFile(file);
	if (leaf === null) session.resetLeaf();
	else session.branch(leaf);

	if (!session.getSessionName()) {
		session.appendSessionInfo(deriveSessionName(basename(session.getCwd())));
	}
}

async function openWorktreeSession(
	pi: ExtensionAPI,
	ctx: ExtensionCommandContext,
	options: {
		readonly root: string;
		readonly parentRoot: string;
		readonly baseCommit: string;
		readonly parentSession: string;
		readonly parentName: string | undefined;
		readonly sessionDir: string | undefined;
		readonly context: WorktreeContext;
	},
): Promise<void> {
	const target = SessionManager.create(options.root, options.sessionDir, {
		parentSession: options.parentSession,
	});
	const file = target.getSessionFile();
	const header = target.getHeader();
	if (file === undefined || header === null) {
		throw new Error("No session file for the worktree.");
	}

	const { context } = options;
	const session =
		context.kind === "all"
			? SessionManager.inMemory(options.root, undefined, [
					header,
					...context.branch,
				])
			: target;
	const directoryName = basename(options.root);
	let name = directoryName;
	if (context.kind === "summary") {
		name = context.title;
	} else if (options.parentName) {
		const suffix = directoryName.slice(directoryName.lastIndexOf("-") + 1);
		name = `${options.parentName} · worktree ${suffix}`;
	}
	session.appendSessionInfo(name);
	if (ctx.model) session.appendModelChange(ctx.model.provider, ctx.model.id);
	session.appendThinkingLevelChange(pi.getThinkingLevel());

	const metadata = createWorktreeMetadata({
		worktreeRoot: options.root,
		parentRoot: options.parentRoot,
		baseCommit: options.baseCommit,
	});
	session.appendCustomEntry(WORKTREE_METADATA_TYPE, metadata);
	if (context.kind === "summary") {
		session.appendCustomMessageEntry(CONTEXT_TYPE, context.prompt, true);
	}
	await flushSessionFile(session, file);

	const result = await ctx.switchSession(file, {
		withSession: async (replacement) => {
			replacement.ui.notify(
				`Worktree: ${metadata.worktreeRoot}\nPatch: ${metadata.patchPath}\nSend a message to continue.`,
				"info",
			);
		},
	});

	if (result.cancelled) {
		ctx.ui.notify(
			`Switch cancelled. Retained worktree: ${options.root}\nSession: ${file}`,
			"info",
		);
	}
}

async function announceWorktreeUpdate(
	pi: ExtensionAPI,
	ctx: ExtensionCommandContext,
	root: string,
): Promise<void> {
	const checkpoint = await createSnapshot({
		cwd: root,
		description: "worktree update checkpoint",
	});
	if (checkpoint.ok) {
		pi.events.emit(SNAPSHOT_RESET_EVENT, checkpoint.snapshot);
	} else {
		ctx.ui.notify(
			`Worktree updated, but snapshot reset failed: ${checkpoint.error}`,
			"warning",
		);
	}
	pi.sendMessage(
		{
			customType: "worktree-update",
			content:
				"The worktree now matches the parent checkout. All previous local worktree changes were discarded. Re-read relevant files before further edits. Subsequent patches use the new base.",
			display: true,
		},
		{ deliverAs: "nextTurn" },
	);
}

type CommandOptions = Parameters<ExtensionAPI["registerCommand"]>[1];

export default function worktree(pi: ExtensionAPI): void {
	pi.on("session_start", async (_event, ctx) => {
		const state = getWorktreeState(ctx.cwd, ctx.sessionManager.getEntries());

		if (state.kind === "invalid") {
			ctx.ui.notify(state.error, "error");
		}

		ctx.ui.setStatus(
			STATUS_ID,
			state.kind === "worktree"
				? ctx.ui.theme.fg("accent", "[🏗️ WORKTREE]")
				: undefined,
		);

		if (state.kind !== "none") {
			pi.registerCommand("worktree-update", updateCommand);
			return;
		}

		// Leave storage errors to the command handler.
		const insideManagedWorktree = await isManagedWorktree(ctx.cwd).catch(
			() => false,
		);
		if (!insideManagedWorktree) {
			pi.registerCommand("worktree", openCommand);
		}
	});

	pi.on("agent_end", async (_event, ctx) => {
		const state = getWorktreeState(ctx.cwd, ctx.sessionManager.getEntries());

		if (state.kind === "none") {
			return;
		}

		if (state.kind === "invalid") {
			ctx.ui.notify(`${state.error} The patch is stale or absent.`, "error");
			return;
		}

		try {
			const patchPath = await exportWorktreePatch(state.metadata);
			ctx.ui.notify(
				patchPath === null ? "No worktree changes." : `Patch: ${patchPath}`,
				"info",
			);
		} catch (error) {
			const message = errorMessage(error);
			ctx.ui.notify(
				`Patch export failed: ${message}\nThe patch is stale or absent: ${state.metadata.patchPath}`,
				"error",
			);
		}
	});

	const updateCommand: CommandOptions = {
		description: "Replace this worktree with the current parent checkout",
		handler: async (args, ctx) => {
			if (ctx.mode !== "tui") {
				ctx.ui.notify("worktree-update requires interactive mode", "error");
				return;
			}
			if (!ctx.isIdle()) {
				ctx.ui.notify("Wait for the current turn to finish.", "error");
				return;
			}
			if (args.trim()) {
				ctx.ui.notify("Usage: /worktree-update", "error");
				return;
			}
			const state = getWorktreeState(ctx.cwd, ctx.sessionManager.getEntries());
			if (state.kind !== "worktree") {
				ctx.ui.notify(
					state.kind === "invalid" ? state.error : "Not a worktree session.",
					"error",
				);
				return;
			}
			const sessionManager = ctx.sessionManager;
			if (!(sessionManager instanceof SessionManager)) {
				ctx.ui.notify(
					"The session cannot persist a new worktree base.",
					"error",
				);
				return;
			}
			const confirmed = await ctx.ui.confirm(
				"Replace worktree?",
				`Discard all local changes and extra files, including ignored files, in ${state.metadata.worktreeRoot}. Replace them with the current checkout at ${state.metadata.parentRoot}. Session history remains unchanged.`,
			);
			if (!confirmed) return;
			if (!ctx.isIdle()) {
				ctx.ui.notify("Wait for the current turn to finish.", "error");
				return;
			}
			try {
				const patchPath = await updateWorktree(state.metadata, (metadata) => {
					sessionManager.appendCustomEntry(WORKTREE_METADATA_TYPE, metadata);
				});
				await announceWorktreeUpdate(pi, ctx, state.metadata.worktreeRoot);
				ctx.ui.notify(
					patchPath === null
						? "Worktree updated. No worktree changes."
						: `Worktree updated. Patch: ${patchPath}`,
					"info",
				);
			} catch (error) {
				ctx.ui.notify(
					`Worktree update failed: ${errorMessage(error)}\nThe worktree can be incomplete. The patch is stale or absent: ${state.metadata.patchPath}`,
					"error",
				);
			}
		},
	};

	const openCommand: CommandOptions = {
		description: "Open a new session in an isolated worktree",
		handler: async (args, ctx) => {
			if (ctx.mode !== "tui") {
				ctx.ui.notify("worktree requires interactive mode", "error");
				return;
			}

			if (!ctx.isIdle()) {
				ctx.ui.notify("Wait for the current turn to finish.", "error");
				return;
			}

			if (args.trim()) {
				ctx.ui.notify("Usage: /worktree", "error");
				return;
			}
			const session = ctx.sessionManager;
			const parentSession = session.getSessionFile();
			if (!(session instanceof SessionManager) || parentSession === undefined) {
				ctx.ui.notify(
					"Worktree sessions require a saved parent session.",
					"error",
				);
				return;
			}

			const context = await selectWorktreeContext(ctx);
			if (context === null) return;
			if (!ctx.isIdle()) {
				ctx.ui.notify("Wait for the current turn to finish.", "error");
				return;
			}

			const parentName = session.getSessionName();
			try {
				await persistWorktreeParent(session, parentSession);
			} catch (error) {
				ctx.ui.notify(
					`Cannot save parent session: ${errorMessage(error)}`,
					"error",
				);
				return;
			}

			const title =
				context.kind === "summary" ? context.title : basename(ctx.cwd);
			const result = await createWorktree(ctx.cwd, title);
			if (!result.ok) {
				ctx.ui.notify(result.error, "error");
				return;
			}

			try {
				await openWorktreeSession(pi, ctx, {
					...result,
					parentSession,
					parentName,
					sessionDir: session.getCustomSessionDir(),
					context,
				});
			} catch (error) {
				const notice = `${errorMessage(error)}\nRetained worktree: ${result.root}`;
				try {
					ctx.ui.notify(notice, "error");
				} catch {
					// Session replacement can invalidate ctx before a failure returns.
					console.error(notice);
				}
			}
		},
	};
}
