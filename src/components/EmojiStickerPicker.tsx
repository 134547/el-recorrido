import React, { useState } from 'react';

export interface StickerDef {
  id: string;
  label: string;
  emoji?: string;
  bg: string;
  text: string;
  border: string;
  shape: 'bubble' | 'burst' | 'heart' | 'pill';
}

export const CHAT_STICKERS: StickerDef[] = [
  { id: 'miss_you', label: 'MISS YOU', emoji: '💖', bg: 'bg-rose-500', text: 'text-white', border: 'border-rose-600', shape: 'bubble' },
  { id: 'yes', label: 'YES!', emoji: '🎉', bg: 'bg-sky-500', text: 'text-white', border: 'border-sky-600', shape: 'burst' },
  { id: 'no', label: 'NO!', emoji: '✖️', bg: 'bg-slate-900', text: 'text-white', border: 'border-slate-950', shape: 'burst' },
  { id: 'hello', label: 'HELLO!', emoji: '👋', bg: 'bg-sky-100', text: 'text-sky-900', border: 'border-sky-300', shape: 'bubble' },
  { id: 'hi', label: 'Hi', emoji: '❤️', bg: 'bg-slate-200', text: 'text-slate-900', border: 'border-slate-300', shape: 'bubble' },
  { id: 'thank_you', label: 'THANK YOU', emoji: '❤️', bg: 'bg-sky-200', text: 'text-slate-900', border: 'border-sky-300', shape: 'bubble' },
  { id: 'love', label: 'LOVE', emoji: '❤️', bg: 'bg-rose-500', text: 'text-white', border: 'border-rose-600', shape: 'pill' },
  { id: 'miss_you_blue', label: 'MISS YOU', emoji: '💕', bg: 'bg-sky-200', text: 'text-slate-900', border: 'border-sky-300', shape: 'bubble' },
  { id: 'red_heart', label: '❤️', bg: 'bg-transparent', text: 'text-rose-500', border: 'border-transparent', shape: 'heart' },
  { id: 'broken_heart', label: '💔', bg: 'bg-transparent', text: 'text-rose-500', border: 'border-transparent', shape: 'heart' },
  { id: 'haha', label: 'HAHA!', emoji: '😂', bg: 'bg-amber-400', text: 'text-slate-950', border: 'border-amber-500', shape: 'burst' },
  { id: 'omg', label: 'OMG!', emoji: '😱', bg: 'bg-purple-600', text: 'text-white', border: 'border-purple-700', shape: 'burst' },
  { id: 'sorry', label: 'SORRY!', emoji: '🥺', bg: 'bg-indigo-100', text: 'text-indigo-900', border: 'border-indigo-300', shape: 'bubble' },
  { id: 'on_way', label: 'ON THE WAY', emoji: '🚌', bg: 'bg-emerald-600', text: 'text-white', border: 'border-emerald-700', shape: 'pill' },
  { id: 'call_me', label: 'CALL ME', emoji: '📞', bg: 'bg-teal-600', text: 'text-white', border: 'border-teal-700', shape: 'pill' },
];

export const SMILEY_EMOJIS: string[] = [
  // Row 1-2: Happy, Laughing, Love, Cool
  '😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂', '🙂', '🙃',
  '😉', '😊', '😇', '🥰', '😍', '🤩', '😘', '😗', '😚', '😙',
  '🥲', '😎', '🤓', '🧐', '🥳', '🤠', '😏', '🤗', '🤭', '🤫',
  // Row 3-4: Tongue, Wacky, Surprised, Shocked
  '😋', '😛', '😜', '🤪', '😝', '🤑', '🫠', '🤔', '🤐', '🤨',
  '😐', '😑', '😶', '😶‍🌫️', '🙄', '😬', '🤥', '😌', '😔', '😪',
  '🤤', '😴', '😵', '😵‍💫', '🤯', '😮', '😯', '😲', '😳', '🥺',
  // Row 5-6: Sad, Worried, Cry, Angry, Sick, Fun
  '😦', '😧', '😨', '😰', '😥', '😢', '😭', '😱', '😖', '😣',
  '😞', '😓', '😩', '😫', '🥱', '😤', '😡', '😠', '🤬', '😈',
  '👿', '💀', '☠️', '😷', '🤒', '🤕', '🤢', '🤮', '🤧', '🥵',
  '🥶', '🥴', '🤡', '🥸', '👻', '👽', '🤖', '💩', '😺', '😸',
];

export const TOUR_AND_HEARTS: string[] = [
  '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '💔', '💕',
  '💖', '💗', '💓', '💞', '🔥', '✨', '⭐', '💯', '🎉', '🎊',
  '👍', '👎', '👌', '✌️', '🤞', '🤟', '🤘', '👏', '🙌', '🙏',
  '💪', '🤝', '👋', '🫡', '🫶', '👑', '💎', '🚀', '🚌', '🚗',
  '⛰️', '🏔️', '🌊', '💧', '🌴', '🌳', '🌅', '🌙', '📸', '📍',
  '🗺️', '🧭', '🍽️', '☕', '🍕', '🍦', '🎵', '🎶', '✅', '❌',
];

export function parseStickerMessage(text: string): StickerDef | null {
  const match = text.trim().match(/^\[STICKER:([a-z0-9_]+)\]$/i);
  if (!match) return null;
  return CHAT_STICKERS.find((s) => s.id === match[1].toLowerCase()) || null;
}

export function formatStickerPreview(text?: string): string {
  if (!text) return '';
  const st = parseStickerMessage(text);
  if (!st) return text;
  return st.shape === 'heart' ? st.label : `${st.emoji ? `${st.emoji} ` : ''}${st.label}`;
}

export function StickerBubble({ sticker }: { sticker: StickerDef }) {
  if (sticker.shape === 'heart') {
    return (
      <div className="py-1 px-2 text-5xl leading-none select-none drop-shadow-sm">
        {sticker.label}
      </div>
    );
  }
  const shapeCls =
    sticker.shape === 'burst'
      ? 'rounded-2xl -rotate-2 border-2 border-dashed'
      : sticker.shape === 'pill'
        ? 'rounded-full border-2'
        : 'rounded-2xl rounded-bl-sm border-2';

  return (
    <div
      className={`inline-flex items-center gap-1.5 px-3.5 py-2 font-display font-black text-sm tracking-wide shadow-md select-none ${sticker.bg} ${sticker.text} ${sticker.border} ${shapeCls}`}
    >
      {sticker.emoji && <span className="text-base leading-none">{sticker.emoji}</span>}
      <span>{sticker.label}</span>
    </div>
  );
}

interface EmojiStickerPickerProps {
  onPickEmoji: (emoji: string) => void;
  onSendSticker: (sticker: StickerDef) => void;
}

export function EmojiStickerPicker({ onPickEmoji, onSendSticker }: EmojiStickerPickerProps) {
  const [tab, setTab] = useState<'smileys' | 'tour' | 'stickers'>('smileys');

  return (
    <div className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shrink-0">
      {/* Compact category tabs */}
      <div className="grid grid-cols-3 gap-1 px-2 pt-1.5 pb-1 border-b border-slate-100 dark:border-slate-800">
        {(
          [
            { id: 'smileys', label: '😀 Smileys' },
            { id: 'stickers', label: '🏷️ Stickers' },
            { id: 'tour', label: '❤️ Fun & Tour' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`py-1 rounded-lg text-[10px] font-bold transition-colors ${
              tab === t.id
                ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Scrollable grid */}
      <div className="h-[190px] overflow-y-auto p-2">
        {tab === 'smileys' && (
          <div className="grid grid-cols-7 gap-1">
            {SMILEY_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => onPickEmoji(em)}
                className="h-9 rounded-lg flex items-center justify-center text-xl hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-90 transition-transform"
              >
                {em}
              </button>
            ))}
          </div>
        )}

        {tab === 'tour' && (
          <div className="grid grid-cols-7 gap-1">
            {TOUR_AND_HEARTS.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => onPickEmoji(em)}
                className="h-9 rounded-lg flex items-center justify-center text-xl hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-90 transition-transform"
              >
                {em}
              </button>
            ))}
          </div>
        )}

        {tab === 'stickers' && (
          <div className="grid grid-cols-3 gap-2">
            {CHAT_STICKERS.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => onSendSticker(st)}
                className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 border border-slate-200/70 dark:border-slate-700 flex items-center justify-center active:scale-95 transition-transform"
                title={`Send ${st.label}`}
              >
                {st.shape === 'heart' ? (
                  <span className="text-3xl leading-none">{st.label}</span>
                ) : (
                  <span
                    className={`px-2 py-1 text-[10px] font-black leading-tight text-center ${st.bg} ${st.text} ${st.border} ${
                      st.shape === 'burst'
                        ? 'rounded-lg border border-dashed'
                        : st.shape === 'pill'
                          ? 'rounded-full border'
                          : 'rounded-lg rounded-bl-xs border'
                    }`}
                  >
                    {st.emoji ? `${st.emoji} ` : ''}
                    {st.label}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
