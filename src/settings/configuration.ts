import * as vscode from "vscode";

// In-memory model selection (avoids settings.json race conditions)
let cachedModelId = "";
let cachedVendor = "";
let cachedFamily = "";

/**
 * Get the configuration for Inline Suggest extension
 */
export function getConfig<T>(key: string, defaultValue: T): T {
    const config = vscode.workspace.getConfiguration("inlineSuggest");
    return config.get<T>(key, defaultValue);
}

/**
 * Update the in-memory model selection
 */
export function setSelectedModel(id: string, vendor: string, family: string) {
    cachedModelId = id;
    cachedVendor = vendor;
    cachedFamily = family;
    console.log(`[InlineSuggest] setSelectedModel: id="${id}", vendor="${vendor}", family="${family}"`);
}

/**
 * Select a language model based on user configuration
 * Priority: in-memory cache > config file > any available
 */
export async function selectModel(): Promise<
    vscode.LanguageModelChat | undefined
> {
    // Use in-memory cache first
    let modelId = cachedModelId;
    let vendor = cachedVendor;
    let family = cachedFamily;

    // Fallback to config if cache is empty
    if (!modelId && !vendor && !family) {
        modelId = getConfig<string>("model.id", "");
        vendor = getConfig<string>("model.vendor", "");
        family = getConfig<string>("model.family", "");
    }

    console.log(
        `[InlineSuggest] selectModel: id="${modelId}", vendor="${vendor}", family="${family}"`,
    );

    // Build selector: vendor + id gives the most precise match
    const selector: vscode.LanguageModelChatSelector = {};
    if (vendor) {
        selector.vendor = vendor;
    }
    if (modelId) {
        selector.id = modelId;
    }
    if (family) {
        selector.family = family;
    }

    const models = await vscode.lm.selectChatModels(selector);
    console.log(`[InlineSuggest] selectModel: found ${models.length} model(s)`);
    return models[0];
}
