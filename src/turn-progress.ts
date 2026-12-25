import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { Container, Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { extractMessageText } from "./utils/message-text";

export const TURN_TODO_TOOL_NAME = "turn_progress";
const parameters = Type.Object({
	steps: Type.Array(
		Type.Object({
			text: Type.String({
				description: "Short, single-line implementation step",
				maxLength: 100,
				pattern: "^(?=.*\\S)[^\\x00-\\x1f\\x7f-\\x9f\\u2028\\u2029]+$",
			}),
			status: Type.Union([
				Type.Literal("pending"),
				Type.Literal("in_progress"),
				Type.Literal("completed"),
			]),
		}),
		{ minItems: 1, maxItems: 6 },
	),
});

const markers = { pending: "○", in_progress: "→", completed: "✓" } as const;

function clearPlan(ctx: ExtensionContext): void {
	if (ctx.hasUI) ctx.ui.setWidget(TURN_TODO_TOOL_NAME, undefined);
}

export default function turnTodo(pi: ExtensionAPI): void {
	pi.on("message_start", async (event, ctx) => {
		if (event.message.role === "user") clearPlan(ctx);
	});
	pi.on("agent_settled", async (_event, ctx) => clearPlan(ctx));

	pi.registerTool({
		name: TURN_TODO_TOOL_NAME,
		label: "Implementation Plan",
		description:
			"Replace the live checklist for the current implementation request. Include every step, in order, with its current status. The checklist clears when the run ends.",
		promptSnippet: "Show the current implementation checklist above the editor",
		promptGuidelines: [
			`Start each implementation turn with ${TURN_TODO_TOOL_NAME} as the first call in the first tool batch. List initial information gathering as the first checklist step and include independent calls for that work in the same batch.`,
			`Treat the initial checklist as provisional. Use ${TURN_TODO_TOOL_NAME} to add, remove, or reorder planned steps as new information changes the plan, and update it at milestones. Batch updates with the next action if neither depends on the other.`,
			`Mark steps complete only after success. Skip a standalone ${TURN_TODO_TOOL_NAME} call just to mark the last step complete. Report unfinished steps in the final reply.`,
		],
		parameters,
		renderShell: "self",
		renderCall() {
			return new Container();
		},
		renderResult(result, _options, theme, context) {
			if (!context.isError) return new Container();
			const message = extractMessageText(result.content, "\n");
			return new Text(
				theme.fg("error", `${TURN_TODO_TOOL_NAME}: ${message}`),
				0,
				0,
			);
		},
		async execute(_id, { steps }, _signal, _onUpdate, ctx) {
			const completed = steps.filter((step) => step.status === "completed");
			const lines = [
				`Implementation plan · ${completed.length}/${steps.length} complete`,
			];
			for (const step of steps) {
				lines.push(`${markers[step.status]} ${step.text.trim()}`);
			}
			if (ctx.hasUI) ctx.ui.setWidget(TURN_TODO_TOOL_NAME, lines);
			return {
				content: [{ type: "text", text: lines.join("\n") }],
				details: undefined,
			};
		},
	});
}
