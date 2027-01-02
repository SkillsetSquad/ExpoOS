export const templateKinds = ['invitation', 'verification', 'password-reset', 'smtp-test'] as const;
export type TemplateKind = (typeof templateKinds)[number];
export type TemplateDraft = { subject: string; html: string };

export const templateVariables = [
  { name: 'firstname', label: 'First name', sample: 'Jamie' },
  { name: 'fullname', label: 'Full name', sample: 'Jamie Chen' },
  { name: 'recipientemail', label: 'Recipient email', sample: 'jamie@example.test' },
  { name: 'organizationname', label: 'Organization name', sample: 'Example Events' },
  { name: 'appname', label: 'App name', sample: 'ExpoOS' }
] as const;
export type TemplateVariable = (typeof templateVariables)[number]['name'];
export type TemplateValues = Record<TemplateVariable, string>;

const action = (label: string) => '<div data-email-action="true">' + label + '</div>';

export const emailTemplates = {
  invitation: {
    label: 'Team invitation',
    actionPath: '/invite',
    actionLabel: 'Open invitation',
    subject: 'You’re invited to ExpoOS',
    html:
      '<p>You’ve been invited to join an ExpoOS team. This invitation expires in seven days.</p>' +
      action('Open invitation')
  },
  verification: {
    label: 'Email verification',
    actionPath: '/api/auth/verify-email',
    actionLabel: 'Confirm email',
    subject: 'Confirm your email',
    html:
      '<p>Confirm that this address is yours. If you did not create an account, ignore this email.</p>' +
      action('Confirm email')
  },
  'password-reset': {
    label: 'Password reset',
    actionPath: '/sign-in',
    actionLabel: 'Set a new password',
    subject: 'Reset your password',
    html:
      '<p>Choose a new password for your account. If you did not ask for this, ignore this email.</p>' +
      action('Set a new password')
  },
  'smtp-test': {
    label: 'SMTP test',
    actionPath: null,
    actionLabel: null,
    subject: 'ExpoOS test email',
    html: '<p>Your SMTP server accepted this test email from ExpoOS.</p>'
  }
} satisfies Record<
  TemplateKind,
  TemplateDraft & { label: string; actionPath: string | null; actionLabel: string | null }
>;

export type TemplateView = TemplateDraft & {
  kind: TemplateKind;
  revision: number;
  custom: boolean;
};
