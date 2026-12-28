import {
  ButtonRow,
  Form,
  InputRow,
  LabelRow,
  Section,
  SelectRow,
  type FormSectionElement,
} from "@paperback/types";

import { clearSavedChapters, countSavedChapters } from "./chapterCache";
import { PROVIDERS, type Provider } from "./models";
import { translateParagraphs } from "./translate";

const STATE_PROVIDER = "quanben-translator";
const keyName = (provider: Provider) => `quanben-api-key-${provider}`;

export function getProvider(): Provider {
  const stored = Application.getState(STATE_PROVIDER);
  return PROVIDERS.find((p) => p.id === stored)?.id ?? "google";
}

export function getApiKey(provider: Provider): string {
  const stored = Application.getSecureState(keyName(provider));
  return typeof stored === "string" ? stored : "";
}

function saveApiKey(provider: Provider, value: string): void {
  Application.setSecureState(value.trim(), keyName(provider));
}

export class QuanbenSettingsForm extends Form {
  private testResult = "Not tested";

  override getSections(): FormSectionElement<unknown>[] {
    const provider = getProvider();
    return [
      Section(
        {
          id: "quanben-translator",
          header: "Translator",
          footer:
            "Titles and descriptions always use Google Translate. This choice is for chapter text. Gemini has a free key from aistudio.google.com. DeepSeek is paid: platform.deepseek.com. Keys are stored securely on this device.",
        },
        [
          SelectRow("provider", {
            title: "Translate Chapters With",
            layout: "list",
            value: [provider],
            minItemCount: 1,
            maxItemCount: 1,
            items: PROVIDERS,
            onValueChange: Application.Selector(
              this as QuanbenSettingsForm,
              "handleProviderChange",
            ),
          }),
          InputRow("gemini-key", {
            title: "Gemini API Key",
            value: getApiKey("gemini"),
            isSecureEntry: true,
            isHidden: provider !== "gemini",
            onValueChange: Application.Selector(
              this as QuanbenSettingsForm,
              "handleGeminiKeyChange",
            ),
          }),
          InputRow("deepseek-key", {
            title: "DeepSeek API Key",
            value: getApiKey("deepseek"),
            isSecureEntry: true,
            isHidden: provider !== "deepseek",
            onValueChange: Application.Selector(
              this as QuanbenSettingsForm,
              "handleDeepSeekKeyChange",
            ),
          }),
        ],
      ),
      Section({ id: "quanben-test", header: "Test" }, [
        ButtonRow("test", {
          title: "Test Chapter Translator",
          onSelect: Application.Selector(this as QuanbenSettingsForm, "handleTest"),
        }),
        LabelRow("test-result", { title: "Result", subtitle: this.testResult }),
      ]),
      Section(
        {
          id: "quanben-saved",
          header: "Saved Chapters",
          footer:
            "The last 50 translated chapters are kept, so reopening one is free. Clear them to get new translations.",
        },
        [
          LabelRow("saved-count", { title: "Saved", value: String(countSavedChapters()) }),
          ButtonRow("clear-saved", {
            title: "Clear Saved Chapters",
            onSelect: Application.Selector(this as QuanbenSettingsForm, "handleClearSaved"),
          }),
        ],
      ),
    ];
  }

  async handleProviderChange(value: string[]): Promise<void> {
    Application.setState(value[0] ?? "google", STATE_PROVIDER);
    this.testResult = "Not tested";
    this.reloadForm();
  }

  async handleGeminiKeyChange(value: string): Promise<void> {
    saveApiKey("gemini", value);
  }

  async handleDeepSeekKeyChange(value: string): Promise<void> {
    saveApiKey("deepseek", value);
  }

  async handleClearSaved(): Promise<void> {
    clearSavedChapters();
    this.reloadForm();
  }

  async handleTest(): Promise<void> {
    this.testResult = "Testing...";
    this.reloadForm();
    try {
      const out = await translateParagraphs(["你好，世界。"], getProvider(), false);
      this.testResult = `Working: ${out.paragraphs.join(" ")}`;
    } catch (error) {
      this.testResult = error instanceof Error ? error.message : String(error);
    }
    this.reloadForm();
  }
}
