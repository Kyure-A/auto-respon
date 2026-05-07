import { chromium, type Browser, type BrowserContext, type Cookie } from "playwright";
import type { AppConfig } from "./config.js";
import type { StoredSession, SubmitStatus } from "./types.js";

export type ResponSubmitInput = {
  discordUserId: string;
  session: StoredSession;
  attendCode: string;
};

export type ResponSubmitOutput = {
  status: SubmitStatus;
  reason?: string;
};

export type ManualLoginOutput = {
  session: StoredSession;
};

export type SessionCheckResult = {
  ok: boolean;
  httpStatus?: number;
  responStatus?: string;
  reason?: string;
};

export class ResponClient {
  constructor(private readonly config: AppConfig) {}

  async manualLogin(): Promise<ManualLoginOutput> {
    const browser = await chromium.launch({ headless: this.config.playwrightHeadless });
    const context = await browser.newContext();

    try {
      const page = await context.newPage();
      await page.goto(this.config.responAttendUrl, { waitUntil: "domcontentloaded" });
      await page.goto(`${this.config.responBaseUrl}/ct/attend/pc`, {
        waitUntil: "domcontentloaded"
      });

      await page.waitForFunction(
        async () => {
          const response = await fetch("/api/authcheck", { credentials: "include" });
          const json = await response.json();
          return json.status === "ok";
        },
        undefined,
        { timeout: this.config.responLoginTimeoutMs }
      );

      const displayName = await extractDisplayName(page);
      return {
        session: {
          cookies: await context.cookies(this.config.responBaseUrl),
          displayName
        }
      };
    } finally {
      await browser.close();
    }
  }

  async verifySession(session: StoredSession): Promise<boolean> {
    return (await this.checkSession(session)).ok;
  }

  async checkSession(session: StoredSession): Promise<SessionCheckResult> {
    try {
      return await this.authcheck(session);
    } catch (error) {
      return {
        ok: false,
        reason: error instanceof Error ? error.message : "unknown authcheck error"
      };
    }
  }

  async submitAttendCode(input: ResponSubmitInput): Promise<ResponSubmitOutput> {
    return withBrowser(async (browser) => {
      const context = await browser.newContext();
      await addCookies(context, input.session.cookies);
      const page = await context.newPage();

      try {
        await page.goto(this.config.responAttendUrl, { waitUntil: "domcontentloaded" });

        const blocked = await detectManualBarrier(page);
        if (blocked) {
          return { status: "reauth_required", reason: blocked };
        }

        const codeInput = await firstVisibleLocator(page, [
          "input[name='code']",
          "input#code",
          "input[placeholder*='9']",
          "input[aria-label*='9']",
          "input[type='tel']",
          "input[type='number']",
          "input[type='text']"
        ]);
        if (!codeInput) {
          const text = await page.locator("body").innerText({ timeout: 5000 }).catch(() => "");
          if (/(login|ログイン|unauthorized|認証|relogin)/i.test(text) || page.url().includes("login")) {
            return { status: "reauth_required", reason: "attendance code input was not found on login page" };
          }
          return {
            status: "unexpected_page",
            reason: withPageExcerpt("attendance code input was not found", text)
          };
        }

        await codeInput.fill(input.attendCode);
        await clickFirst(page, [
          "button[type='submit']",
          "input[type='submit']",
          "button:has-text('GO')",
          "input[value='GO']",
          "button:has-text('送信')",
          "button:has-text('提出')",
          "button:has-text('確認')",
          "a:has-text('送信')",
          "a:has-text('提出')",
          "a:has-text('確認')"
        ]);

        await page.waitForLoadState("domcontentloaded", { timeout: 10_000 }).catch(() => undefined);

        const confirmButton = await firstVisibleLocator(page, [
          "button:has-text('送信')",
          "button:has-text('提出')",
          "button:has-text('登録')",
          "input[type='submit']",
          "a:has-text('送信')",
          "a:has-text('提出')"
        ]);
        if (confirmButton) {
          await confirmButton.click();
        }

        await page.waitForTimeout(1200);
        const text = await page.locator("body").innerText({ timeout: 5000 }).catch(() => "");
        if (/(完了|提出しました|送信しました|受付|submitted|complete)/i.test(text)) {
          return { status: "success" };
        }

        const lateBarrier = await detectManualBarrier(page);
        if (lateBarrier) {
          return { status: "reauth_required", reason: lateBarrier };
        }

        return {
          status: "unexpected_page",
          reason: withPageExcerpt("completion message was not detected", text)
        };
      } catch (error) {
        return {
          status: "failed",
          reason: error instanceof Error ? error.message : "unknown respon submission error"
        };
      } finally {
        await context.close();
      }
    });
  }

  private async authcheck(session: StoredSession): Promise<SessionCheckResult> {
    const cookieHeader = session.cookies
      .map((cookie) => `${cookie.name}=${cookie.value}`)
      .join("; ");
    const response = await fetch(`${this.config.responBaseUrl}/api/authcheck`, {
      headers: {
        cookie: cookieHeader,
        accept: "application/json"
      },
      redirect: "manual"
    });
    if (!response.ok) {
      return {
        ok: false,
        httpStatus: response.status,
        reason: `HTTP ${response.status}`
      };
    }
    const json = await response.json();
    return {
      ok: json.status === "ok",
      httpStatus: response.status,
      responStatus: typeof json.status === "string" ? json.status : undefined,
      reason: typeof json.reason === "string" ? json.reason : undefined
    };
  }
}

function withPageExcerpt(reason: string, text: string): string {
  const excerpt = sanitizePageText(text);
  return excerpt ? `${reason}\n画面メッセージ:\n${excerpt}` : reason;
}

export function sanitizePageText(text: string): string {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => !isBoilerplateLine(line))
    .filter(Boolean)
    .join("\n")
    .slice(0, 500);
}

function isBoilerplateLine(line: string): boolean {
  return [
    /^筑波大学$/,
    /^English\s*\|\s*スマホ$/,
    /^アプリ未設定の方は$/,
    /^アプリに設定するサーバは$/,
    /^https:\/\/atmnb\.tsukuba\.ac\.jp\/?$/,
    /^©\s*\d{4}\s+respon, Inc\. All rights reserved\.$/
  ].some((pattern) => pattern.test(line));
}

async function withBrowser<T>(callback: (browser: Browser) => Promise<T>): Promise<T> {
  const browser = await chromium.launch({ headless: true });
  try {
    return await callback(browser);
  } finally {
    await browser.close();
  }
}

async function addCookies(context: BrowserContext, cookies: Cookie[]): Promise<void> {
  if (cookies.length === 0) {
    return;
  }
  await context.addCookies(cookies);
}

async function extractDisplayName(page: { evaluate: <T>(fn: () => T | Promise<T>) => Promise<T> }) {
  return page.evaluate(() => {
    const body = document.body.innerText;
    const match = body.match(/(?:氏名|名前|Name)[:：]\s*(.+)/);
    return match?.[1]?.trim() ?? null;
  });
}

async function firstVisibleLocator(page: import("playwright").Page, selectors: string[]) {
  for (const selector of selectors) {
    const locator = page.locator(selector).first();
    if (await locator.isVisible({ timeout: 1000 }).catch(() => false)) {
      return locator;
    }
  }
  return null;
}

async function clickFirst(page: import("playwright").Page, selectors: string[]): Promise<boolean> {
  const locator = await firstVisibleLocator(page, selectors);
  if (!locator) {
    return false;
  }
  await locator.click();
  return true;
}

async function detectManualBarrier(page: import("playwright").Page): Promise<string | null> {
  const text = await page.locator("body").innerText({ timeout: 5000 }).catch(() => "");
  if (/(captcha|recaptcha|認証コード|二段階|2段階|多要素|MFA|位置情報|location)/i.test(text)) {
    return "manual verification barrier was detected";
  }
  return null;
}
