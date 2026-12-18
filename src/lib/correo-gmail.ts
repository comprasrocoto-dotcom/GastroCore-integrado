import { connect as tlsConnect } from "node:tls";

/**
 * Envío de correo por SMTP de Gmail con "Contraseña de aplicación"
 * (17/12/2026, mismo método que ya usa Banco de Facturas en su Edge
 * Function `enviar-correos`, a pedido de Mariluz, para no depender de un
 * servicio externo nuevo como Resend).
 *
 * Secretos (Vercel → Project Settings → Environment Variables; NUNCA en el
 * código ni en Git): `GMAIL_APP_USUARIO` (el correo de Gmail que manda,
 * ej. comprasrocoto@gmail.com) y `GMAIL_APP_CLAVE` (la Contraseña de
 * aplicación de 16 caracteres que genera Google — nunca la contraseña real
 * de la cuenta). Mariluz las carga ella misma en Vercel; este código nunca
 * las pide ni las muestra.
 *
 * Sin esos dos secretos, `enviarCorreoGmail` devuelve `enviado: false` con
 * un mensaje claro, sin romper nada de lo que ya funciona.
 */

function b64(input: string | Uint8Array): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : Buffer.from(input);
  return buf.toString("base64");
}

function partir76(s: string): string {
  return s.replace(/(.{76})/g, "$1\r\n");
}

// "Nombre <a@b.com>, c@d.com" -> ['a@b.com', 'c@d.com'] (sin repetidos)
function direcciones(...listas: Array<string | undefined | null>): string[] {
  const out: string[] = [];
  for (const l of listas) {
    for (const parte of String(l || "").split(/[,;]/)) {
      const m = parte.match(/<([^>]+)>/);
      const d = (m ? m[1] : parte).trim().toLowerCase();
      if (/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(d) && !out.includes(d)) out.push(d);
    }
  }
  return out;
}

// Punto al inicio de línea se duplica (RFC 5321) y todo termina en CRLF
function cuerpoData(mime: string): string {
  return mime
    .replace(/\r?\n/g, "\r\n")
    .split("\r\n")
    .map((l) => (l.startsWith(".") ? "." + l : l))
    .join("\r\n");
}

function armarMimeHtml(opts: { de: string; para: string; asunto: string; html: string }): string {
  const cab = [
    `From: Gastro Central <${opts.de}>`,
    `To: ${opts.para}`,
    `Date: ${new Date().toUTCString()}`,
    `Subject: =?UTF-8?B?${b64(opts.asunto || "")}?=`,
    "MIME-Version: 1.0",
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    partir76(b64(opts.html || "")),
  ];
  return cab.join("\r\n");
}

// el error que se guarda/devuelve: nunca la clave
function errorSeguro(e: unknown, clave: string): string {
  let t = String((e as { message?: string })?.message || e || "error");
  if (clave) t = t.split(clave).join("***");
  return t.slice(0, 500);
}

// cliente SMTP mínimo con TLS directo al 465 (EHLO, AUTH LOGIN, MAIL FROM, RCPT TO, DATA, QUIT)
async function smtpEnviar(usuario: string, clave: string, rcpt: string[], mime: string): Promise<void> {
  const socket = tlsConnect({ host: "smtp.gmail.com", port: 465, servername: "smtp.gmail.com" });
  let buf = "";

  socket.on("data", (chunk: Buffer) => {
    buf += chunk.toString("utf8");
  });

  const esperarConexion = new Promise<void>((resolve, reject) => {
    socket.once("secureConnect", () => resolve());
    socket.once("error", reject);
  });

  const leer = (): Promise<{ codigo: number; texto: string }> =>
    new Promise((resolve, reject) => {
      const vencido = setTimeout(() => {
        socket.off("data", revisar);
        reject(new Error("el servidor de correo no respondió a tiempo"));
      }, 60000);
      const revisar = () => {
        const lineas = buf.split("\r\n");
        const ult = lineas.length > 1 ? lineas[lineas.length - 2] : "";
        if (lineas[lineas.length - 1] === "" && /^\d{3}( |$)/.test(ult)) {
          clearTimeout(vencido);
          socket.off("data", revisar);
          const t = buf;
          buf = "";
          resolve({ codigo: Number(ult.slice(0, 3)), texto: t.replace(/\r\n/g, " | ").slice(0, 300) });
        }
      };
      revisar();
      socket.on("data", revisar);
    });

  const escribir = (s: string): Promise<void> =>
    new Promise((resolve, reject) => {
      socket.write(s + "\r\n", (err) => (err ? reject(err) : resolve()));
    });

  const paso = async (linea: string | null, esperado: number[], que: string) => {
    if (linea !== null) await escribir(linea);
    const r = await leer();
    if (!esperado.includes(r.codigo)) throw new Error(que + ": el servidor respondió " + r.texto);
    return r;
  };

  try {
    await esperarConexion;
    await paso(null, [220], "saludo");
    await paso("EHLO gastro-central", [250], "EHLO");
    await paso("AUTH LOGIN", [334], "AUTH");
    await paso(b64(usuario), [334], "usuario");
    try {
      await paso(b64(clave), [235], "contraseña");
    } catch (_e) {
      throw new Error(
        "Gmail rechazó el usuario o la contraseña de aplicación (revisá los secretos GMAIL_APP_USUARIO / GMAIL_APP_CLAVE)."
      );
    }
    await paso(`MAIL FROM:<${usuario}>`, [250], "remitente");
    for (const d of rcpt) await paso(`RCPT TO:<${d}>`, [250, 251], "destinatario " + d);
    await paso("DATA", [354], "DATA");
    await paso(cuerpoData(mime) + "\r\n.", [250], "envío");
    await paso("QUIT", [221], "QUIT").catch(() => {});
  } finally {
    try {
      socket.end();
    } catch (_e) {
      /* ya cerrada */
    }
  }
}

export async function enviarCorreoGmail(opts: {
  para: string;
  asunto: string;
  html: string;
}): Promise<{ enviado: boolean; error?: string }> {
  const usuario = (process.env.GMAIL_APP_USUARIO || "").trim();
  const clave = (process.env.GMAIL_APP_CLAVE || "").replace(/\s+/g, "");
  if (!usuario || !clave) {
    return {
      enviado: false,
      error: "Faltan los secretos GMAIL_APP_USUARIO / GMAIL_APP_CLAVE en Vercel.",
    };
  }
  const rcpt = direcciones(opts.para);
  if (!rcpt.length) return { enviado: false, error: "destinatario inválido" };

  const mime = armarMimeHtml({ de: usuario, para: opts.para, asunto: opts.asunto, html: opts.html });
  try {
    await smtpEnviar(usuario, clave, rcpt, mime);
    return { enviado: true };
  } catch (e) {
    return { enviado: false, error: errorSeguro(e, clave) };
  }
}
