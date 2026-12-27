import {
  AdvancedSearchForm,
  Form,
  InputRow,
  LabelRow,
  Section,
  SelectRow,
  ToggleRow,
  WebViewRow,
  type Cookie,
  type FormItemElement,
  type FormSectionElement,
  type SearchQuery,
} from "@paperback/types";

import {
  STATUSES,
  TRANSLATION_MODES,
  type SearchMetadata,
  type TranslationMode,
} from "./models";
import { LOGIN_URL, isSignedIn } from "./session";

const STATE_TRANSLATION_MODE = "wtrlab-translation-mode";
const STATE_FALLBACK_MODE = "wtrlab-fallback-mode";
const STATE_REQUIRE_SIGN_IN = "wtrlab-require-sign-in";
const STATE_SHOW_HEADING = "wtrlab-show-heading";
const STATE_SHOW_NOTICE = "wtrlab-show-notice";

export class WTRLabAdvancedSearchForm extends AdvancedSearchForm {
  private searchMetadata: SearchMetadata;

  constructor(searchQuery: SearchQuery<SearchMetadata>) {
    super();
    this.searchMetadata = searchQuery.metadata ?? {};
  }

  override getSearchQueryMetadata(): SearchMetadata {
    return this.searchMetadata;
  }

  override getSections(): FormSectionElement<unknown>[] {
    return [
      Section("status", [
        SelectRow("status", {
          title: "Status",
          layout: "list",
          value: this.searchMetadata.status ? [this.searchMetadata.status] : ["ALL"],
          minItemCount: 0,
          maxItemCount: 1,
          items: STATUSES.map((s) => ({ id: s.id, title: s.title })),
          onValueChange: Application.Selector(
            this as WTRLabAdvancedSearchForm,
            "handleStatusChange",
          ),
        }),
      ]),
      Section("order", [
        ToggleRow("ascending", {
          title: "Sort Ascending",
          subtitle: "Toggle on to sort in ascending order",
          value: this.searchMetadata.ascending ?? false,
          onValueChange: Application.Selector(
            this as WTRLabAdvancedSearchForm,
            "handleAscendingChange",
          ),
        }),
      ]),
    ];
  }

  async handleStatusChange(value: string[]): Promise<void> {
    this.searchMetadata.status = value[0];
  }

  async handleAscendingChange(value: boolean): Promise<void> {
    this.searchMetadata.ascending = value;
  }
}

export class WTRLabSettingsForm extends Form {
  private accountStatus = "Checking...";
  private signInLink = "";
  private userAgent: string | undefined;

  constructor(private readonly saveCookies: (cookies: Cookie[]) => void) {
    super();
  }

  override formWillAppear(): void {
    void this.refreshAccount();
  }

  private async refreshAccount(): Promise<void> {
    try {
      this.userAgent = await Application.getDefaultUserAgent();
      this.accountStatus = (await isSignedIn()) ? "Signed in" : "Not signed in";
    } catch {
      this.accountStatus = "Could not check";
    }
    this.reloadForm();
  }

  override getSections(): FormSectionElement<unknown>[] {
    return [
      Section(
        {
          id: "wtrlab-account",
          header: "Account",
          footer:
            "Use Continue with Email; Google blocks sign-in inside apps. When the email arrives, copy its link without opening it, paste it above, then open Sign In again.",
        },
        [
          LabelRow("account-status", { title: "Status", value: this.accountStatus }),
          InputRow("sign-in-link", {
            title: "Email Sign-in Link",
            value: this.signInLink,
            onValueChange: Application.Selector(
              this as WTRLabSettingsForm,
              "handleSignInLinkChange",
            ),
          }),
          WebViewRow("sign-in", {
            title: this.signInLink ? "Sign In with Pasted Link" : "Sign In",
            request: {
              url: this.signInLink || LOGIN_URL,
              method: "GET",
              headers: this.userAgent ? { "user-agent": this.userAgent } : undefined,
            },
            onComplete: Application.Selector(this as WTRLabSettingsForm, "handleSignInComplete"),
            onCancel: Application.Selector(this as WTRLabSettingsForm, "handleSignInCancel"),
          }),
          ToggleRow("require-sign-in", {
            title: "Require Sign-in",
            subtitle: "Hide titles until you are signed in to WTR-LAB",
            value: getRequireSignInSetting(),
            onValueChange: Application.Selector(
              this as WTRLabSettingsForm,
              "handleRequireSignInChange",
            ),
          }),
        ],
      ),
      Section(
        {
          id: "wtrlab-translation",
        },
        [this.translationModeRow(), this.fallbackModeRow()],
      ),
      Section(
        {
          id: "wtrlab-reader",
        },
        [this.showHeadingRow(), this.showNoticeRow()],
      ),
    ];
  }

  translationModeRow(): FormItemElement<unknown> {
    return SelectRow("translation-mode", {
      title: "Translation",
      subtitle: "AI may need a WTR-LAB login. Web and Web+ load more slowly.",
      layout: "list",
      value: [getTranslationModeSetting()],
      minItemCount: 1,
      maxItemCount: 1,
      items: TRANSLATION_MODES,
      onValueChange: Application.Selector(
        this as WTRLabSettingsForm,
        "handleTranslationModeChange",
      ),
    });
  }

  fallbackModeRow(): FormItemElement<unknown> {
    return SelectRow("fallback-mode", {
      title: "If Unavailable, Use",
      layout: "list",
      value: [getFallbackModeSetting() ?? "off"],
      minItemCount: 1,
      maxItemCount: 1,
      items: [{ id: "off", title: "Nothing (show the error)" }, ...TRANSLATION_MODES],
      onValueChange: Application.Selector(this as WTRLabSettingsForm, "handleFallbackModeChange"),
    });
  }

  showHeadingRow(): FormItemElement<unknown> {
    return ToggleRow("show-heading", {
      title: "Show Chapter Heading",
      value: getShowHeadingSetting(),
      onValueChange: Application.Selector(
        this as WTRLabSettingsForm,
        "handleShowHeadingChange",
      ),
    });
  }

  showNoticeRow(): FormItemElement<unknown> {
    return ToggleRow("show-notice", {
      title: "Show Fallback Notice",
      subtitle: "Show a small note when the backup translation was used",
      value: getShowNoticeSetting(),
      onValueChange: Application.Selector(
        this as WTRLabSettingsForm,
        "handleShowNoticeChange",
      ),
    });
  }

  async handleSignInLinkChange(value: string): Promise<void> {
    const link = value.trim();
    // Only ever open WTR-LAB's own links in the sign-in window.
    const next = /^https:\/\/(?:[a-z0-9-]+\.)*wtr-lab\.com\/\S+$/i.test(link) ? link : "";
    if (next === this.signInLink) return;
    this.signInLink = next;
    this.reloadForm();
  }

  async handleSignInComplete(cookies: Cookie[]): Promise<void> {
    this.saveCookies(cookies);
    this.signInLink = "";
    await this.refreshAccount();
  }

  async handleSignInCancel(): Promise<void> {}

  async handleRequireSignInChange(value: boolean): Promise<void> {
    Application.setState(value, STATE_REQUIRE_SIGN_IN);
    this.reloadForm();
  }

  async handleTranslationModeChange(value: string[]): Promise<void> {
    Application.setState(toTranslationMode(value[0]) ?? "ai", STATE_TRANSLATION_MODE);
    this.reloadForm();
  }

  async handleFallbackModeChange(value: string[]): Promise<void> {
    Application.setState(toTranslationMode(value[0]) ?? "off", STATE_FALLBACK_MODE);
    this.reloadForm();
  }

  async handleShowHeadingChange(value: boolean): Promise<void> {
    Application.setState(value, STATE_SHOW_HEADING);
    this.reloadForm();
  }

  async handleShowNoticeChange(value: boolean): Promise<void> {
    Application.setState(value, STATE_SHOW_NOTICE);
    this.reloadForm();
  }
}

function toTranslationMode(value: unknown): TranslationMode | undefined {
  return TRANSLATION_MODES.find((mode) => mode.id === value)?.id;
}

export function getTranslationModeSetting(): TranslationMode {
  return toTranslationMode(Application.getState(STATE_TRANSLATION_MODE)) ?? "ai";
}

/** Undefined when the user turned the fallback off. */
export function getFallbackModeSetting(): TranslationMode | undefined {
  return toTranslationMode(Application.getState(STATE_FALLBACK_MODE) ?? "web");
}

export function getRequireSignInSetting(): boolean {
  return (Application.getState(STATE_REQUIRE_SIGN_IN) as boolean | undefined) ?? true;
}

export function getShowHeadingSetting(): boolean {
  return (Application.getState(STATE_SHOW_HEADING) as boolean | undefined) ?? true;
}

export function getShowNoticeSetting(): boolean {
  return (Application.getState(STATE_SHOW_NOTICE) as boolean | undefined) ?? true;
}
