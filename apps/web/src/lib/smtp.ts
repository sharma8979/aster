import net from "node:net";
import tls from "node:tls";
import { randomUUID } from "node:crypto";

export type SmtpOptions = { host: string; port: number; user?: string; password?: string; from: string; timeoutMs?: number; /** trust a self-signed server (tests only) */ insecureTls?: boolean };
export type SmtpMessage = { to: string; subject: string; text: string };

const ADDR = /^[^\s<>()\[\]\\,;:"\r\n]+@[^\s<>()\[\]\\,;:"\r\n]+$/;
const bareAddress = (a: string) => (a.match(/<([^<>]+)>\s*$/)?.[1] ?? a).trim();

/** Header values must never contain line breaks (header injection). Non-ASCII is sent as RFC 2047. */
function headerValue(v: string) {
  if (/[\r\n]/.test(v)) throw new Error("Invalid header value");
  return /^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v, "utf8").toString("base64")}?=`;
}

export function buildMessage(from: string, m: SmtpMessage, now = new Date()): string {
  const body = Buffer.from(m.text, "utf8").toString("base64").replace(/(.{76})/g, "$1\r\n");
  return [
    `From: ${from.replace(/[\r\n]/g, "")}`,
    `To: ${m.to}`,
    `Subject: ${headerValue(m.subject)}`,
    `Date: ${now.toUTCString()}`,
    `Message-ID: <${randomUUID()}@${(bareAddress(from).split("@")[1] ?? "localhost")}>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    body,
  ].join("\r\n");
}

/** Minimal SMTP submission client: implicit TLS (465) or STARTTLS, AUTH PLAIN/LOGIN, one text message. */
export async function sendSmtp(o: SmtpOptions, m: SmtpMessage): Promise<void> {
  const rcpt = bareAddress(m.to), sender = bareAddress(o.from);
  if (!ADDR.test(rcpt) || !ADDR.test(sender)) throw new Error("Invalid email address");
  const data = buildMessage(o.from, m).replace(/^\./gm, ".."); // validates headers before any connection is made
  const timeout = o.timeoutMs ?? 15_000;
  const tlsOpts = { host: o.host, servername: o.host, rejectUnauthorized: !o.insecureTls };

  let socket: net.Socket = o.port === 465 ? tls.connect({ ...tlsOpts, port: o.port }) : net.connect({ host: o.host, port: o.port });
  socket.setTimeout(timeout, () => socket.destroy(new Error("SMTP timeout")));
  let buf = "";
  let waiter: { resolve: (r: { code: number; text: string }) => void; reject: (e: Error) => void } | null = null;
  let failure: Error | null = null;
  const pump = () => {
    // a reply is complete at the first line shaped "NNN text" (a space, not a dash, after the code)
    const lines = buf.split("\r\n");
    for (let i = 0; i < lines.length - 1; i++) {
      if (/^\d{3} /.test(lines[i]) || /^\d{3}$/.test(lines[i])) {
        const text = lines.slice(0, i + 1).join("\n");
        buf = lines.slice(i + 1).join("\r\n");
        const w = waiter; waiter = null;
        w?.resolve({ code: Number(lines[i].slice(0, 3)), text });
        return;
      }
    }
  };
  const attach = (s: net.Socket) => {
    s.on("data", (d) => { buf += d.toString("utf8"); if (buf.length > 100_000) s.destroy(new Error("SMTP reply too large")); if (waiter) pump(); });
    s.on("error", (e) => { failure = e; waiter?.reject(e); waiter = null; });
    s.on("close", () => { if (!failure) failure = new Error("SMTP connection closed"); waiter?.reject(failure); waiter = null; });
  };
  attach(socket);
  const reply = (expect: number[]) => new Promise<{ code: number; text: string }>((resolve, reject) => {
    if (failure) return reject(failure);
    waiter = {
      resolve: (r) => (expect.includes(r.code) ? resolve(r) : reject(new Error(`SMTP ${r.code}: ${r.text.slice(0, 200)}`))),
      reject,
    };
    pump();
  });
  const send = async (line: string, expect: number[]) => { socket.write(line + "\r\n"); return reply(expect); };

  try {
    await reply([220]);
    let ehlo = await send(`EHLO testmaster`, [250]);
    if (o.port !== 465 && /STARTTLS/i.test(ehlo.text)) {
      await send("STARTTLS", [220]);
      const plain = socket;
      plain.removeAllListeners("data"); plain.removeAllListeners("error"); plain.removeAllListeners("close");
      buf = "";
      socket = tls.connect({ ...tlsOpts, socket: plain });
      socket.setTimeout(timeout, () => socket.destroy(new Error("SMTP timeout")));
      attach(socket);
      await new Promise<void>((res, rej) => { socket.once("secureConnect", () => res()); socket.once("error", rej); });
      ehlo = await send(`EHLO testmaster`, [250]);
    } else if (o.port !== 465 && o.user && !/^(localhost|127\.0\.0\.1|::1)$/.test(o.host)) {
      throw new Error("Refusing to send SMTP credentials without TLS");
    }
    if (o.user) {
      const token = Buffer.from(`\0${o.user}\0${o.password ?? ""}`).toString("base64");
      await send(`AUTH PLAIN ${token}`, [235]);
    }
    await send(`MAIL FROM:<${sender}>`, [250]);
    await send(`RCPT TO:<${rcpt}>`, [250, 251]);
    await send("DATA", [354]);
    await send(`${data}\r\n.`, [250]);
    await send("QUIT", [221]).catch(() => undefined);
  } finally {
    socket.destroy();
  }
}
