/** The letter a key pressed stands for in a shortcut, in lower case; null when it isn't one character. */
export function keyLetter({ key, code }: Pick<KeyboardEvent, "key" | "code">): string | null {
  // On a keyboard with other letters (Cyrillic, say), the key where the letter is on a Latin one.
  return /^[\x20-\x7e]$/.test(key) ? key.toLowerCase() : key.length === 1 ? code.replace(/^Key/, "").toLowerCase() : null;
}
