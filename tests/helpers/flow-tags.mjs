// Every button of the bot's conversation carries the mark of its draft (lib/telegram-flow/steps.ts, `tagged`):
// `f:save~1a2b3c`. Tests name buttons by their plain data, so these add the mark of the card being pressed, as
// Telegram would send it, and take it off the buttons a reply shows. tests/telegram-stale-cards.mjs tests the mark itself.
export const tagOf = draft => (draft?.data?.id ?? '').replace(/[^0-9a-z]/gi, '').toLowerCase().slice(-6);
export const plain = data => typeof data === 'string' ? data.replace(/^(f:.*)~[0-9a-z]{1,6}$/, '$1') : data;
/** The input as pressed on the current card of `draft`. */
export const pressOn = (draft, input) => input?.callback?.startsWith('f:') && tagOf(draft) && plain(input.callback) === input.callback ? { ...input, callback: `${input.callback}~${tagOf(draft)}` } : input;
/** A reply with its buttons' marks taken off, for comparing with what a test spells out. */
export const unmarked = reply => reply?.keyboard?.inline ? { ...reply, keyboard: { ...reply.keyboard, inline: reply.keyboard.inline.map(row => row.map(button => 'callback_data' in button ? { ...button, callback_data: plain(button.callback_data) } : button)) } } : reply;
/** `advance` as a test drives it: buttons pressed on the current card. */
export const pressing = advance => (draft, input, ctx, chat) => advance(draft, pressOn(draft, input), ctx, chat);
