import { readFile } from "node:fs/promises";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

// Keep main-agent workflow rules out of the AGENTS.md context that subagents share.
export default async function guidance(pi: ExtensionAPI): Promise<void> {
	const markdown = await readFile(
		new URL("./guidance.md", import.meta.url),
		"utf8",
	);
	const sections = new Map<string, string[]>();
	let content: string[] = [];

	for (const line of markdown.split(/\r?\n/)) {
		if (line.startsWith("# ")) {
			const name = line
				.slice(2)
				.trim()
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, "-")
				.replace(/^-|-$/g, "");
			content = [];
			sections.set(name, content);
		} else {
			content.push(line);
		}
	}

	const guidanceSections = Array.from(
		sections,
		([name, lines]) => [name, lines.join("\n").trim()] as const,
	);

	pi.on("before_agent_start", async (event) => {
		for (const [name, content] of guidanceSections) {
			event.systemPromptOptions.sections[name] = content;
		}
	});

	pi.registerCommand("system-prompt-preview", {
		description: "Preview the system prompt with main-agent guidance",
		handler: async (_args, ctx) => {
			const prompt = ctx.getSystemPrompt();
			const preview = ["System prompt preview"];
			if (prompt) preview.push(prompt);
			for (const [name, content] of guidanceSections) {
				if (!content) continue;
				const section = `<${name}>\n${content}\n</${name}>`;
				if (!prompt.includes(section)) preview.push(section);
			}
			ctx.ui.notify(preview.join("\n\n"), "info");
		},
	});
}
