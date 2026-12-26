---
name: contrast
description: >
  Compare viable approaches when a consequential choice remains open,
  evidence conflicts, or an untested assumption drives the proposal.
  Skip routine and settled choices.
---

# Contrast

Expose assumptions and gaps so the user can choose an approach that fits the purpose.

1. State the purpose, constraints, and assumptions that affect the choice. Ask only if the answer changes the recommendation.
2. Compare two or three options that differ in structure or scope. Give the user's proposal a fair test. Include no change or a smaller change if viable. If only one option is viable, explain why without inventing alternatives.
3. Apply the same criteria to each option. State what it makes easy, what it makes hard, and what rules it out. Show only differences that affect the choice.
4. Recommend an option. State what evidence can change the recommendation.

## Optional moves

Pick one or two if they clarify the choice:

- **Analogy:** Find a comparable problem and state where the analogy breaks.
- **Mismatch:** Identify what conflicts with the design, requirements, or data. Name any missing evidence.
- **Reframe:** Try a different representation, a broader problem, or the opposite approach.
- **Limit:** Isolate a smaller problem and state what remains outside its scope.
- **Change perspective:** Compare the design from the perspective of its caller, maintainer, tester, operator, or user. Use types, data flow, state, or examples to make the difference concrete.

## Evidence and decisions

- Identify a boundary case, failure path, or hostile input that can disprove the proposal. Use checks that the current task permits. A comparison does not grant implementation authority or replace verification.
- Separate observations from inferences. Report contrary results plainly. If the design fits, say so without inventing objections.
- Once the user decides, raise a new material concern once, then follow the decision.
- Summarize a consequential decision in the conversation. Name the alternatives that the user rejected and why. Record it in a file only if the project has a decision log or the user requests it.
