import 'server-only';

import { Resolver } from 'node:dns/promises';
import { isIP, Socket } from 'node:net';
import ipaddr from 'ipaddr.js';
import nodemailer from 'nodemailer';

export type SmtpSettings = {
  hostname: string;
  port: 465 | 587;
  username: string;
  password: string;
  fromAddress: string;
  fromName: string | null;
};

type Message = { to: string; subject: string; text: string; html?: string };
type MailError = 'hostname' | 'network' | 'tls' | 'authentication' | 'rejected' | 'timeout';

const messages: Record<MailError, string> = {
  hostname: 'Enter a public SMTP hostname.',
  network: 'Could not connect to the SMTP server. Check the hostname and port.',
  tls: 'Could not establish a trusted TLS connection to the SMTP server.',
  authentication: 'The SMTP server rejected the username or password.',
  rejected: 'The SMTP server did not accept the message. Check the sender address.',
  timeout: 'The SMTP server took too long to respond.'
};

export class SmtpError extends Error {
  constructor(
    readonly reason: MailError,
    /** The server was never reached, so sending again cannot deliver a duplicate. */
    readonly unsent = false
  ) {
    super(messages[reason]);
  }
}

// A DNS name only. Do not accept URLs, numeric addresses, or single-label names.
export function isSmtpHostname(value: string) {
  const label = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
  return (
    value.length <= 253 &&
    !isIP(value) &&
    new RegExp('^(?:' + label + '\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$', 'i').test(value)
  );
}

const ipv6Global = ipaddr.IPv6.parse('2000::');

export function isPublicSmtpAddress(address: string) {
  if (!isIP(address) || address.includes('%')) return false;
  const ip = ipaddr.parse(address);
  if (ip.range() !== 'unicast') return false;
  if (ip instanceof ipaddr.IPv6) return ip.match(ipv6Global, 3);
  // Azure's platform service uses this public-looking address inside virtual networks.
  return ip.toString() !== '168.63.129.16';
}

function errorCode(error: unknown, key: 'code' | 'originalCode' = 'code') {
  if (!error || typeof error !== 'object') return undefined;
  const code: unknown = Reflect.get(error, key);
  return typeof code === 'string' ? code : undefined;
}

async function publicAddress(hostname: string) {
  if (!isSmtpHostname(hostname)) throw new SmtpError('hostname');
  const dns = new Resolver({ timeout: 2000, tries: 1 });
  const absolute = hostname + '.';
  async function answers(query: Promise<string[]>) {
    try {
      return await query;
    } catch (error) {
      if (errorCode(error) === 'ENODATA' || errorCode(error) === 'ENOTFOUND') return [];
      throw new SmtpError('network', true);
    }
  }
  try {
    const records = (
      await Promise.all([answers(dns.resolve4(absolute)), answers(dns.resolve6(absolute))])
    ).flat();
    if (!records.length) throw new SmtpError('network', true);
    if (!records.every(isPublicSmtpAddress)) throw new SmtpError('hostname');
    return records[0];
  } finally {
    dns.cancel();
  }
}

function safeError(error: unknown, sending: boolean): SmtpError {
  if (error instanceof SmtpError) return error;
  const code = errorCode(error);
  if (code === 'EAUTH') return new SmtpError('authentication');
  if (code === 'ETIMEDOUT' || code === 'ETIMEOUT') return new SmtpError('timeout');
  // The mail library relabels socket errors and keeps the certificate or TLS code here.
  const cause = errorCode(error, 'originalCode') ?? code ?? '';
  if (code === 'ETLS' || /CERT|TLS|SSL|SIGNATURE/.test(cause)) return new SmtpError('tls');
  if (sending && (code === 'EENVELOPE' || code === 'EMESSAGE')) return new SmtpError('rejected');
  return new SmtpError('network', ['ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH'].includes(cause));
}

export async function runSmtp(settings: SmtpSettings, message?: Message) {
  const address = await publicAddress(settings.hostname);
  const socket = new Socket();
  const options = {
    host: address,
    port: settings.port,
    socket,
    secure: settings.port === 465,
    requireTLS: settings.port === 587,
    tls: {
      servername: settings.hostname,
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2' as const
    },
    forceAuth: true,
    auth: { user: settings.username, pass: settings.password },
    connectionTimeout: 4500,
    greetingTimeout: 4500,
    socketTimeout: 6500,
    disableFileAccess: true,
    disableUrlAccess: true,
    logger: false,
    debug: false
  };
  // oxlint-disable-next-line import/no-named-as-default-member -- Tests replace the SMTP factory on the default export.
  const { createTransport } = nodemailer;
  const transport = createTransport(options);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SmtpError('timeout')), 14_000);
  });
  try {
    if (!message) {
      await Promise.race([transport.verify(), deadline]);
      return;
    }
    const result = await Promise.race([
      transport.sendMail({
        ...message,
        to: { address: message.to, name: '' },
        from: { address: settings.fromAddress, name: settings.fromName ?? '' }
      }),
      deadline
    ]);
    if (!result.accepted.length) throw new SmtpError('rejected');
  } catch (error) {
    throw safeError(error, Boolean(message));
  } finally {
    clearTimeout(timer);
    socket.destroy();
    transport.close();
  }
}
