import { describe, it } from "node:test";
import net from "node:net";
import { expect } from "./helpers/expect";
import { buildMessage, sendSmtp } from "../src/lib/smtp";

/** A tiny in-process SMTP server that records what it is sent. */
function fakeServer(opts: { authOk?: boolean } = {}) {
  const got = { commands: [] as string[], data: "" };
  const server = net.createServer((sock) => {
    let inData = false;
    sock.write("220 fake ESMTP\r\n");
    let buf = "";
    sock.on("data", (d) => {
      buf += d.toString();
      let i: number;
      while ((i = buf.indexOf("\r\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (inData) {
          if (line === ".") { inData = false; sock.write("250 queued\r\n"); } else got.data += line + "\n";
          continue;
        }
        got.commands.push(line);
        if (line.startsWith("EHLO")) sock.write("250-fake\r\n250 AUTH PLAIN\r\n");
        else if (line.startsWith("AUTH")) sock.write(opts.authOk === false ? "535 bad credentials\r\n" : "235 ok\r\n");
        else if (line === "DATA") { inData = true; sock.write("354 go\r\n"); }
        else if (line === "QUIT") { sock.write("221 bye\r\n"); sock.end(); }
        else sock.write("250 ok\r\n");
      }
    });
  });
  return new Promise<{ port: number; got: typeof got; close: () => void }>((res) =>
    server.listen(0, "127.0.0.1", () => res({ port: (server.address() as net.AddressInfo).port, got, close: () => server.close() })));
}

describe("SMTP client", () => {
  it("delivers a message with the right envelope and a decodable body", async () => {
    const s = await fakeServer();
    await sendSmtp({ host: "127.0.0.1", port: s.port, from: "TestMaster <no-reply@example.com>" }, { to: "a@b.com", subject: "Reset", text: "Hello\n.dot line\nreset link" });
    s.close();
    expect(s.got.commands.includes("MAIL FROM:<no-reply@example.com>")).toBe(true);
    expect(s.got.commands.includes("RCPT TO:<a@b.com>")).toBe(true);
    expect(s.got.data.includes("Subject: Reset")).toBe(true);
    const b64 = s.got.data.split("\n\n").pop()!.replace(/\s+/g, "");
    expect(Buffer.from(b64, "base64").toString()).toBe("Hello\n.dot line\nreset link");
  });
  it("authenticates with AUTH PLAIN when credentials are given", async () => {
    const s = await fakeServer();
    await sendSmtp({ host: "127.0.0.1", port: s.port, user: "u", password: "p", from: "x@example.com" }, { to: "a@b.com", subject: "S", text: "t" });
    s.close();
    const auth = s.got.commands.find((c) => c.startsWith("AUTH PLAIN "))!;
    expect(Buffer.from(auth.slice(11), "base64").toString()).toBe("\0u\0p");
  });
  it("fails clearly when the server rejects the login", async () => {
    const s = await fakeServer({ authOk: false });
    let err = "";
    await sendSmtp({ host: "127.0.0.1", port: s.port, user: "u", password: "bad", from: "x@example.com" }, { to: "a@b.com", subject: "S", text: "t" }).catch((e) => (err = String(e.message)));
    s.close();
    expect(err.includes("535")).toBe(true);
  });
  it("rejects header injection and malformed addresses before connecting", async () => {
    let e1 = "", e2 = "";
    await sendSmtp({ host: "127.0.0.1", port: 1, from: "x@example.com" }, { to: "a@b.com\r\nBcc: evil@x.com", subject: "S", text: "t" }).catch((e) => (e1 = e.message));
    await sendSmtp({ host: "127.0.0.1", port: 1, from: "x@example.com" }, { to: "a@b.com", subject: "Hi\r\nBcc: evil@x.com", text: "t" }).catch((e) => (e2 = e.message));
    expect(e1).toBe("Invalid email address");
    expect(e2.length > 0 && !e2.includes("ECONN")).toBe(true);
  });
  it("encodes non-ASCII subjects", () => {
    expect(buildMessage("x@example.com", { to: "a@b.com", subject: "Résultat", text: "t" }).includes("Subject: =?UTF-8?B?")).toBe(true);
  });
});
