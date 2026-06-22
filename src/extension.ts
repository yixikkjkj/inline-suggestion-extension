import * as vscode from "vscode";
import {
    selectModelCommand,
    testCompletionCommand,
} from "./commands/selectModel";
import { InlineSuggestProvider } from "./provider/inlineCompletionProvider";

export function activate(context: vscode.ExtensionContext) {
    console.log("Inline Suggest extension is now active");

    // Register the model selection command
    const selectModelCmd = vscode.commands.registerCommand(
        "inlineSuggest.selectModel",
        selectModelCommand,
    );
    context.subscriptions.push(selectModelCmd);

    // Register the test command
    const testCmd = vscode.commands.registerCommand(
        "inlineSuggest.testCompletion",
        testCompletionCommand,
    );
    context.subscriptions.push(testCmd);

    // Register Inline Completion Provider
    const provider = new InlineSuggestProvider();
    const providerDisposable =
        vscode.languages.registerInlineCompletionItemProvider(
            { pattern: "**" },
            provider,
        );
    context.subscriptions.push(providerDisposable);

    console.log("Inline Suggest: All commands and providers registered");
}

export function deactivate() {
    console.log("Inline Suggest extension is now deactivated");
}
