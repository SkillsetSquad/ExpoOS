import { execFileSync } from 'node:child_process';
import { Resolver } from 'node:dns/promises';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock } from 'node:test';
import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport';
import { SMTPServer } from 'smtp-server';

export const testSmtp = {
  hostname: 'smtp.example.test',
  username: 'fixture-user',
  password: 'fixture-password',
  fromAddress: 'expoos@example.test'
};

export type FixtureMail = { to: string; text: string; subject: string; html: string };

export async function startMailFixture(mailbox: FixtureMail[]) {
  const folder = await mkdtemp(join(tmpdir(), 'expoos-smtp-'));
  let key: Buffer;
  let cert: Buffer;
  try {
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '1',
        '-subj',
        '/CN=' + testSmtp.hostname,
        '-keyout',
        join(folder, 'key.pem'),
        '-out',
        join(folder, 'cert.pem')
      ],
      { stdio: 'ignore' }
    );
    [key, cert] = await Promise.all([
      readFile(join(folder, 'key.pem')),
      readFile(join(folder, 'cert.pem'))
    ]);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }

  async function listen(secure: boolean) {
    const server = new SMTPServer({
      secure,
      key,
      cert,
      disableReverseLookup: true,
      authMethods: ['PLAIN'],
      onAuth(auth, session, callback) {
        if (
          !session.secure ||
          auth.username !== testSmtp.username ||
          auth.password !== testSmtp.password
        ) {
          callback(new Error('Invalid credentials'));
          return;
        }
        callback(null, { user: auth.username });
      },
      onData(stream, session, callback) {
        void simpleParser(stream)
          .then((message) => {
            for (const recipient of session.envelope.rcptTo)
              mailbox.push({
                to: recipient.address,
                text: message.text ?? '',
                subject: message.subject ?? '',
                html: message.html || ''
              });
            callback(null, 'Accepted');
          })
          .catch((error: Error) => callback(error));
      }
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    // A client that refuses the certificate drops the connection, which is expected here.
    server.on('error', () => {});
    return { server, port: (server.server.address() as AddressInfo).port };
  }

  const [starttls, implicit] = await Promise.all([listen(false), listen(true)]);
  // oxlint-disable-next-line import/no-named-as-default-member -- Tests replace the SMTP factory on the default export.
  const { createTransport } = nodemailer;
  const dns4 = mock.method(Resolver.prototype, 'resolve4', async (hostname: string) => {
    if (hostname === 'blocked.example.test.') return ['93.184.215.14', '127.0.0.1'];
    return ['93.184.215.14'];
  });
  const dns6 = mock.method(Resolver.prototype, 'resolve6', async () => []);
  const transport = mock.method(nodemailer, 'createTransport', (options: SMTPTransport.Options) =>
    createTransport({
      ...options,
      // Only the test fixture redirects a vetted IP to a loopback socket.
      host: '127.0.0.1',
      port: options.secure ? implicit.port : starttls.port,
      tls: {
        ...options.tls,
        ca: options.tls?.servername === 'untrusted.example.test' ? undefined : cert
      }
    })
  );
  return async () => {
    dns4.mock.restore();
    dns6.mock.restore();
    transport.mock.restore();
    await Promise.all(
      [starttls, implicit].map(
        ({ server }) => new Promise<void>((resolve) => server.close(resolve))
      )
    );
  };
}
