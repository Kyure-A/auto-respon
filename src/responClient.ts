import { chromium, type Browser } from "playwright";
import type { AppConfig } from "./config.js";
import type { StoredCredential, SubmitStatus } from "./types.js";

export type ResponSubmitInput = {
  discordUserId: string;
  credential: StoredCredential;
  attendCode: string;
};

export type ResponSubmitOutput = {
  status: SubmitStatus;
  reason?: string;
};

export type ManualLoginOutput = {
  credential: StoredCredential;
};

export type SessionCheckResult = {
  ok: boolean;
  httpStatus?: number;
  responStatus?: string;
  reason?: string;
};

export class ResponClient {
  constructor(private readonly config: AppConfig) {}

  async submitAttendCode(input: ResponSubmitInput): Promise<ResponSubmitOutput> {
    return withBrowser(async (browser) => {
      const context = await browser.newContext();
      const page = await context.newPage();

      try {
        await page.goto(this.config.responAttendUrl, { waitUntil: "domcontentloaded" });
        const loginResult = await loginIfNeeded(page, input.credential, this.config.responAttendUrl);
        if (loginResult) {
          return { status: "reauth_required", reason: loginResult };
        }
        if (await isLoginPage(page)) {
          return {
            status: "reauth_required",
            reason: withPageExcerpt("login page was still shown before attendance-code input", await pageText(page))
          };
        }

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

}

async function loginIfNeeded(
  page: import("playwright").Page,
  credential: StoredCredential,
  attendUrl: string
): Promise<string | null> {
  await page.waitForLoadState("domcontentloaded", { timeout: 10_000 }).catch(() => undefined);
  const passwordInput = page.locator("input[type='password']").first();
  const passwordVisible = await passwordInput.isVisible({ timeout: 5000 }).catch(() => false);
  if (!passwordVisible && !(await isLoginPage(page))) {
    return null;
  }
  if (!passwordVisible) {
    return withPageExcerpt("login page was shown but password input was not found", await pageText(page));
  }

  const userInput = await firstVisibleLocator(page, [
    "input[name='username']",
    "input[name='user']",
    "input[name='userid']",
    "input[name='USERID']",
    "input[name='j_user']",
    "input[name='j_username']",
    "input[name='loginfmt']",
    "input[id*='user' i]",
    "input[id*='login' i]",
    "input[type='email']",
    "input[type='text']"
  ]);
  if (!userInput) {
    return withPageExcerpt("login page was shown but user ID input was not found", await pageText(page));
  }

  await userInput.fill(credential.userId);
  await passwordInput.fill(credential.password);
  const clicked = await clickFirst(page, [
    "button[type='submit']",
    "input[type='submit']",
    "button[name='submit']",
    "input[name='submit']",
    "button:has-text('Login')",
    "button:has-text('ログイン')",
    "input[value='Login']",
    "input[value='LOGIN']",
    "input[value='login']",
    "input[value='ログイン']",
    "button"
  ]);
  if (!clicked) {
    return withPageExcerpt("login page was shown but login button was not found", await pageText(page));
  }

  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(2000);
  if (await passwordInput.isVisible({ timeout: 1000 }).catch(() => false)) {
    return withPageExcerpt("login did not leave the password page", await pageText(page));
  }

  await page.goto(attendUrl, { waitUntil: "domcontentloaded" });
  if (await isLoginPage(page)) {
    return withPageExcerpt("login was required again after returning to respon", await pageText(page));
  }

  return null;
}

async function isLoginPage(page: import("playwright").Page): Promise<boolean> {
  if (await page.locator("input[type='password']").first().isVisible({ timeout: 1000 }).catch(() => false)) {
    return true;
  }

  const text = await pageText(page);
  return /Unified Authentication System|User ID\s+\(UTID|Password|Login to University of Tsukuba manaba service/i.test(text);
}

async function pageText(page: import("playwright").Page): Promise<string> {
  return page.locator("body").innerText({ timeout: 5000 }).catch(() => "");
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
