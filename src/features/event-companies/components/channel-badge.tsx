import type { InteractionChannel } from '../types';

const channelConfig: Record<InteractionChannel, string> = {
  NOTE: 'Note',
  EMAIL: 'Email',
  WHATSAPP: 'WhatsApp',
  CALL: 'Call',
  MEETING: 'Meeting',
  OTHER: 'Other'
};

export function channelLabel(channel: InteractionChannel): string {
  return channelConfig[channel] ?? channel;
}

export const channelOptions: { value: InteractionChannel; label: string }[] = Object.entries(
  channelConfig
).map(([value, label]) => ({ value: value as InteractionChannel, label }));
