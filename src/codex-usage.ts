import type { IncomingMessage } from "node:http";
import { get } from "node:https";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const PROVIDER = "openai-codex";
const USAGE_URL = "https://chatgpt.com/backend-api/wham/usage";
const DASHBOARD_URL = "https://chatgpt.com/settings/usage";
const ACCOUNT_CLAIM = "https://api.openai.com/auth";
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 64 * 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readAccountId(token: string): string | null {
	const payload = token.split(".")[1];
	if (!payload) return null;

	try {
		const claims: unknown = JSON.parse(
			Buffer.from(payload, "base64url").toString("utf8"),
		);
		const account = isRecord(claims) ? claims[ACCOUNT_CLAIM] : null;
		const id = isRecord(account) ? account.chatgpt_account_id : null;
		return typeof id === "string" && id.trim() ? id : null;
	} catch {
		return null;
	}
}

function requestUsage(
	token: string,
	accountId: string,
): Promise<IncomingMessage> {
	return new Promise((resolve, reject) => {
		get(
			USAGE_URL,
			{
				headers: {
					Authorization: `Bearer ${token}`,
					"ChatGPT-Account-Id": accountId,
				},
				signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
			},
			resolve,
		).on("error", reject);
	});
}

async function readUsagePayload(body: IncomingMessage): Promise<unknown> {
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of body) {
		if (!Buffer.isBuffer(chunk)) return null;
		size += chunk.byteLength;
		if (size > MAX_RESPONSE_BYTES) return null;
		chunks.push(chunk);
	}
	return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function formatDuration(seconds: number): string {
	const units = [
		[86_400, "day"],
		[3_600, "hour"],
		[60, "minute"],
	] as const;
	for (const [scale, unit] of units) {
		if (seconds % scale === 0) return `${seconds / scale}-${unit}`;
	}
	return `${seconds}-second`;
}

function formatUsage(payload: unknown): string[] | null {
	if (!isRecord(payload)) return null;
	const limit = payload.rate_limit;
	if (limit === null) return [];
	if (!isRecord(limit)) return null;

	const lines: string[] = [];
	for (const window of [limit.primary_window, limit.secondary_window]) {
		if (window === null) continue;
		if (!isRecord(window)) return null;
		const {
			used_percent: used,
			limit_window_seconds: duration,
			reset_at: reset,
		} = window;
		if (typeof used !== "number" || !Number.isFinite(used) || used < 0)
			return null;
		if (
			typeof duration !== "number" ||
			!Number.isSafeInteger(duration) ||
			duration <= 0
		)
			return null;
		if (typeof reset !== "number" || !Number.isSafeInteger(reset) || reset <= 0)
			return null;
		const resetAt = new Date(reset * 1000);
		if (!Number.isFinite(resetAt.getTime())) return null;

		const remaining = Math.max(0, 100 - used).toLocaleString();
		lines.push(
			`${formatDuration(duration)} window: ${remaining}% left. Reset: ${resetAt.toLocaleString()}`,
		);
	}
	return lines;
}

export default function (pi: ExtensionAPI): void {
	pi.registerCommand("codex-usage", {
		description: "Show Codex subscription quota",
		handler: async (_args, ctx) => {
			const resolved = await ctx.modelRegistry
				.getProviderAuth(PROVIDER)
				.catch(() => null);
			if (resolved === null) {
				ctx.ui.notify("Pi cannot resolve the OpenAI Codex login.", "error");
				return;
			}
			const token = resolved?.auth.apiKey;
			if (resolved?.source !== "OAuth" || !token) {
				ctx.ui.notify("No OpenAI Codex login in Pi. Use /login.", "warning");
				return;
			}
			const accountId = readAccountId(token);
			if (!accountId) {
				ctx.ui.notify(
					`No ChatGPT account ID in the Codex login. See ${DASHBOARD_URL}`,
					"warning",
				);
				return;
			}

			try {
				const response = await requestUsage(token, accountId);
				const status = response.statusCode;
				if (status !== 200) {
					response.destroy();
					const message =
						status === 401 || status === 403
							? "ChatGPT rejected the Codex login"
							: "Codex quota request failed";
					const detail = status === undefined ? "" : ` (HTTP ${status})`;
					ctx.ui.notify(`${message}${detail}. See ${DASHBOARD_URL}`, "warning");
					return;
				}

				const payload = await readUsagePayload(response).catch(() => null);
				const lines = formatUsage(payload);
				if (lines === null) {
					ctx.ui.notify(
						`Codex quota data is unreadable. See ${DASHBOARD_URL}`,
						"warning",
					);
				} else if (lines.length === 0) {
					ctx.ui.notify(
						`No Codex quota windows in the response. See ${DASHBOARD_URL}`,
						"info",
					);
				} else {
					ctx.ui.notify(lines.join("\n"), "info");
				}
			} catch {
				ctx.ui.notify(
					`Codex quota request failed. See ${DASHBOARD_URL}`,
					"warning",
				);
			}
		},
	});
}
