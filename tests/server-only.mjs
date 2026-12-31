// Bun runs server tests outside Next.js, which normally resolves this marker.
import { mock } from 'bun:test';

mock.module('server-only', () => ({}));
