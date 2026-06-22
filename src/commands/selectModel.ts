import * as vscode from "vscode";
import { selectModel, setSelectedModel } from "../settings/configuration";

/**
 * Command to select a model for Inline Suggest
 * Lists all available language models (including user BYOK models)
 */
export async function selectModelCommand() {
    console.log("[InlineSuggest] selectModelCommand: started");

    // List all available language models
    const allModels = await vscode.lm.selectChatModels();
    console.log(`[InlineSuggest] Found ${allModels.length} available models`);

    if (allModels.length === 0) {
        vscode.window.showWarningMessage(
            "No language models available. Please configure a BYOK model in VS Code settings.",
        );
        return;
    }

    for (const m of allModels) {
        console.log(
            `[InlineSuggest] Model: ${m.name} (${m.vendor}/${m.family}) id=${m.id}`,
        );
    }

    const items = allModels.map((m) => ({
        label: `${m.vendor}: ${m.name}`,
        description: m.family || "",
        detail: `ID: ${m.id}`,
        model: m,
    }));

    const picked = await vscode.window.showQuickPick(items, {
        placeHolder: "Select a model for Inline Suggest",
    });

    if (picked) {
        console.log(
            `[InlineSuggest] User picked: ${picked.model.name} (id=${picked.model.id}, vendor=${picked.model.vendor})`,
        );

        // Write to in-memory cache immediately (primary mechanism)
        setSelectedModel(
            picked.model.id,
            picked.model.vendor,
            picked.model.family,
        );

        // Also persist to settings.json (secondary, for next session)
        const config = vscode.workspace.getConfiguration("inlineSuggest");
        try {
            await config.update(
                "model.id",
                picked.model.id,
                vscode.ConfigurationTarget.Global,
            );
            await config.update(
                "model.vendor",
                picked.model.vendor,
                vscode.ConfigurationTarget.Global,
            );
            await config.update(
                "model.family",
                picked.model.family,
                vscode.ConfigurationTarget.Global,
            );
        } catch (err) {
            console.error("[InlineSuggest] Failed to persist settings:", err);
        }

        vscode.window.showInformationMessage(
            `Inline Suggest: Using ${picked.model.vendor}:${picked.model.name}`,
        );
    } else {
        console.log("[InlineSuggest] User cancelled model selection");
    }
}

/**
 * Test command: manually trigger a completion request and show the result
 */
export async function testCompletionCommand() {
    console.log("[InlineSuggest] testCompletionCommand: started");

    const editor = vscode.window.activeTextEditor;
    if (!editor) {
        vscode.window.showErrorMessage("No active editor");
        return;
    }

    const document = editor.document;
    const position = editor.selection.active;
    console.log(
        `[InlineSuggest] Test: file=${document.fileName}, pos=${position.line}:${position.character}`,
    );

    // Step 1: Check model
    const model = await selectModel();
    if (!model) {
        vscode.window.showErrorMessage(
            "No model available. Please run 'Inline Suggest: Select Model' first.",
        );
        return;
    }
    console.log(`[InlineSuggest] Test: model=${model.name} (${model.id})`);
    vscode.window.showInformationMessage(`Model found: ${model.name}`);

    // Step 2: Build prompt
    const lineText = document.lineAt(position).text;
    const prefix = document.getText(
        new vscode.Range(0, 0, position.line, position.character),
    );
    const suffix = document.getText(
        new vscode.Range(
            position.line,
            position.character,
            document.lineCount - 1,
            0,
        ),
    );

    const promptText = `Complete this code. Only output the new code to insert, 1-3 lines max. No explanations.

Language: ${document.languageId}

\`\`\`${document.languageId}
${prefix}<|cursor|>${suffix}
\`\`\``;

    console.log(`[InlineSuggest] Test: prompt length=${promptText.length}`);
    const messages = [vscode.LanguageModelChatMessage.User(promptText)];

    // Step 3: Send request
    try {
        vscode.window.showInformationMessage("Sending request to model...");
        const response = await model.sendRequest(messages, {});
        console.log("[InlineSuggest] Test: got response");

        // Step 4: Read response
        let fullText = "";
        for await (const chunk of response.stream) {
            if (chunk instanceof vscode.LanguageModelTextPart) {
                fullText += chunk.value;
            }
        }
        console.log(
            `[InlineSuggest] Test: raw response (${fullText.length} chars): "${fullText}"`,
        );

        // Step 5: Strip markdown code fences
        let cleaned = fullText.trim();
        const fenceMatch = cleaned.match(/^```(?:\w+)?\s*\n?([\s\S]*?)\n?```$/);
        if (fenceMatch) {
            cleaned = fenceMatch[1].trim();
            console.log(
                `[InlineSuggest] Test: stripped code fence, cleaned: "${cleaned}"`,
            );
        }

        vscode.window.showInformationMessage(
            `Response: ${cleaned.substring(0, 100)}...`,
        );

        // Step 6: Insert cleaned code
        const snippet = new vscode.SnippetString(cleaned);
        await editor.insertSnippet(snippet, position);
        vscode.window.showInformationMessage("Inserted response into editor!");
    } catch (error) {
        console.error("[InlineSuggest] Test error:", error);
        vscode.window.showErrorMessage(`Test failed: ${error}`);
    }
}
