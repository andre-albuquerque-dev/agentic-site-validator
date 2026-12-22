import { afterEach, describe, expect, it, vi } from 'vitest';
import { environmentSend, type MessageParams } from './transport.ts';

const create = vi.hoisted(() => vi.fn());
const construct = vi.hoisted(() => vi.fn());
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    beta = { messages: { create } };
    constructor() {
      construct();
    }
  },
}));

const params = { model: 'claude-haiku-5-5', max_tokens: 1, messages: [] } as MessageParams;

afterEach(() => {
  vi.clearAllMocks();
});

describe('environmentSend', () => {
  it('makes one client, and only when something is sent', async () => {
    create.mockResolvedValue({ model: 'claude-haiku-5-5' });
    const send = environmentSend();
    expect(construct).not.toHaveBeenCalled();
    await send(params);
    await send(params);
    expect(construct).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('fails the call, not its creation, when there is no credential', async () => {
    construct.mockImplementationOnce(() => {
      throw new Error('no credentials');
    });
    await expect(environmentSend()(params)).rejects.toThrow('no credentials');
  });
});
