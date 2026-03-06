import type { ClipboardEvent, KeyboardEvent } from 'react';
import { useRef, useState } from 'react';
import { validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english';
import {
  Wallet,
  decodeBase58,
  getBytes,
  hexlify,
  isHexString,
  sha256
} from 'ethers';

type ImportMode = 'mnemonic' | 'privateKey';
type DetectionMode = ImportMode | 'unknown' | 'empty';
type ImportResult = {
  address: string;
  mode: ImportMode;
};

const MAX_WORDS = 24;
const MNEMONIC_WORD_MAX_LENGTH = 8;
const DEFAULT_WORDS = Array.from({ length: MAX_WORDS }, () => '');
const WORD_SET = new Set(wordlist);
const WIF_ALPHABET = /^[123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz]+$/;
const WIF_PREFIX = /^[5KL9c]/;

const sanitizeMnemonicWord = (value: string) =>
  value.toLowerCase().replace(/[^a-z]/g, '');

const sanitizeMnemonicFragment = (value: string) =>
  value.toLowerCase().replace(/[^a-z\s]/g, ' ');

const tokenizeMnemonic = (value: string) =>
  value
    .replace(/[，、；;。]/g, ' ')
    .trim()
    .split(/\s+/)
    .map(sanitizeMnemonicWord)
    .filter(Boolean);

const normalizePrivateKey = (value: string) => {
  const compact = value.trim().replace(/\s+/g, '');

  if (!compact) {
    return '';
  }

  if (compact.startsWith('0x') || compact.startsWith('0X')) {
    return `0x${compact.slice(2)}`;
  }

  return `0x${compact}`;
};

const bigintToBytes = (value: bigint) => {
  let hex = value.toString(16);

  if (hex.length % 2 !== 0) {
    hex = `0${hex}`;
  }

  const matches = hex.match(/.{1,2}/g) ?? [];
  return Uint8Array.from(matches.map((part) => Number.parseInt(part, 16)));
};

const bytesEqual = (left: Uint8Array, right: Uint8Array) => {
  if (left.length !== right.length) {
    return false;
  }

  return left.every((value, index) => value === right[index]);
};

const isWifLike = (value: string) => {
  const compact = value.trim().replace(/\s+/g, '');

  if (compact.length < 51 || compact.length > 52) {
    return false;
  }

  return WIF_PREFIX.test(compact) && WIF_ALPHABET.test(compact);
};

const decodeWifPrivateKey = (value: string) => {
  const compact = value.trim().replace(/\s+/g, '');

  if (!isWifLike(compact)) {
    return null;
  }

  try {
    const decoded = bigintToBytes(decodeBase58(compact));

    if (decoded.length !== 37 && decoded.length !== 38) {
      return null;
    }

    const payload = decoded.slice(0, -4);
    const checksum = decoded.slice(-4);
    const checksumRoundOne = getBytes(sha256(payload));
    const checksumRoundTwo = getBytes(sha256(checksumRoundOne)).slice(0, 4);

    if (!bytesEqual(checksum, checksumRoundTwo)) {
      return null;
    }

    const version = payload[0];

    if (version !== 0x80 && version !== 0xef) {
      return null;
    }

    if (payload.length === 33) {
      return hexlify(payload.slice(1));
    }

    if (payload.length === 34 && payload[33] === 0x01) {
      return hexlify(payload.slice(1, 33));
    }

    return null;
  } catch {
    return null;
  }
};

type ParsedPrivateKey = {
  format: 'hex' | 'wif';
  normalizedKey: string;
};

const parsePrivateKey = (value: string): ParsedPrivateKey | null => {
  const wifKey = decodeWifPrivateKey(value);

  if (wifKey) {
    return {
      format: 'wif',
      normalizedKey: wifKey
    };
  }

  const normalizedKey = normalizePrivateKey(value);

  if (isHexString(normalizedKey, 32)) {
    return {
      format: 'hex',
      normalizedKey
    };
  }

  return null;
};

const detectImportMode = (value: string): DetectionMode => {
  const trimmed = value.trim();

  if (!trimmed) {
    return 'empty';
  }

  const mnemonicTokens = tokenizeMnemonic(trimmed);
  const compact = trimmed.replace(/\s+/g, '');
  const rawHex =
    compact.startsWith('0x') || compact.startsWith('0X')
      ? compact.slice(2)
      : compact;
  const lettersOnly = /^[a-zA-Z]+$/.test(trimmed);
  const hexLike = /^[0-9a-fA-F]+$/.test(rawHex);

  if (mnemonicTokens.length >= 2) {
    return 'mnemonic';
  }

  if (trimmed.startsWith('0x') || trimmed.startsWith('0X')) {
    return 'privateKey';
  }

  if (isWifLike(trimmed)) {
    return 'privateKey';
  }

  if (hexLike && rawHex.length > MNEMONIC_WORD_MAX_LENGTH) {
    return 'privateKey';
  }

  if (lettersOnly) {
    return 'mnemonic';
  }

  if (hexLike) {
    return 'privateKey';
  }

  return 'unknown';
};

const App = () => {
  const [mode, setMode] = useState<ImportMode>('mnemonic');
  const [words, setWords] = useState<string[]>(DEFAULT_WORDS);
  const [starterDraft, setStarterDraft] = useState('');
  const [activeWordIndex, setActiveWordIndex] = useState(0);
  const [privateKey, setPrivateKey] = useState('');
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [copyHint, setCopyHint] = useState('复制地址');
  const [submissionError, setSubmissionError] = useState('');
  const wordRefs = useRef<Array<HTMLInputElement | HTMLTextAreaElement | null>>([]);

  const clearTransientState = () => {
    setImportResult(null);
    setSubmissionError('');
    setCopyHint('复制地址');
  };

  const focusWord = (index: number) => {
    requestAnimationFrame(() => {
      wordRefs.current[index]?.focus();
    });
  };

  const resetEditor = () => {
    setMode('mnemonic');
    setWords([...DEFAULT_WORDS]);
    setStarterDraft('');
    setActiveWordIndex(0);
    setPrivateKey('');
    clearTransientState();
  };

  const highestUsedIndex = words.reduce((last, word, index) => {
    if (word) {
      return index;
    }
    return last;
  }, -1);

  const filledWordCount = words.filter(Boolean).length;
  const hasInputContent =
    filledWordCount > 0 || starterDraft.trim().length > 0 || privateKey.trim().length > 0;
  const showPasteButton = !hasInputContent;
  const showMnemonicStarter = mode === 'mnemonic' && filledWordCount === 0;
  const mnemonicTargetCount: 12 | 24 =
    highestUsedIndex > 11 || activeWordIndex > 11 || filledWordCount > 12 ? 24 : 12;
  const renderedSlotCount =
    mode === 'mnemonic'
      ? Math.min(MAX_WORDS, Math.max(1, highestUsedIndex + 1, activeWordIndex + 1))
      : 0;
  const renderedWords = words.slice(0, renderedSlotCount);
  const mnemonicWords = words.slice(0, mnemonicTargetCount);
  const mnemonicHasGaps = mnemonicWords.some((word) => !word);
  const invalidWordIndices = mnemonicWords.reduce<number[]>((acc, word, index) => {
    if (word && !WORD_SET.has(word)) {
      acc.push(index);
    }
    return acc;
  }, []);
  const mnemonicPhrase = mnemonicWords.join(' ').trim().replace(/\s+/g, ' ');
  const mnemonicChecksumValid =
    !mnemonicHasGaps &&
    filledWordCount === mnemonicTargetCount &&
    invalidWordIndices.length === 0 &&
    validateMnemonic(mnemonicPhrase, wordlist);

  const activeWordValue =
    mode === 'mnemonic'
      ? showMnemonicStarter
        ? starterDraft
        : words[activeWordIndex] ?? ''
      : '';
  const candidateWords =
    mode === 'mnemonic' && activeWordValue
      ? wordlist
          .filter((word) => word.startsWith(activeWordValue))
          .slice(0, 8)
      : [];

  const normalizedPrivateKey = normalizePrivateKey(privateKey);
  const normalizedPrivateKeyBody = normalizedPrivateKey.startsWith('0x')
    ? normalizedPrivateKey.slice(2)
    : normalizedPrivateKey;
  const parsedPrivateKey = parsePrivateKey(privateKey);
  const privateKeyIsWifLike = isWifLike(privateKey);
  const privateKeyHasInvalidHexCharacters =
    privateKey.trim().length > 0 &&
    /[^0-9a-fA-FxX\s]/.test(privateKey);
  const privateKeyIsValid = parsedPrivateKey !== null;

  let helperText = '系统会根据输入内容自动识别为助记词或私钥。';
  let helperTone: 'neutral' | 'danger' | 'success' = 'neutral';

  if (mode === 'mnemonic') {
    if (filledWordCount === 0 && !starterDraft) {
      helperText = '可直接粘贴完整助记词，也可以从第一个词开始逐个输入。';
    } else if (showMnemonicStarter) {
      helperText = '继续输入当前助记词，按空格或点候选词进入下一项。';
    } else if (invalidWordIndices.length > 0) {
      helperTone = 'danger';
      helperText = `第 ${invalidWordIndices[0] + 1} 个单词不在 BIP39 英文词表中。`;
    } else if (filledWordCount < mnemonicTargetCount) {
      helperText = `已输入 ${filledWordCount} / ${mnemonicTargetCount} 个助记词。`;
    } else if (!mnemonicChecksumValid) {
      helperTone = 'danger';
      helperText = '助记词单词有效，但校验和不通过，请检查顺序或拼写。';
    } else {
      helperTone = 'success';
      helperText = '助记词校验通过，可以直接导入。';
    }
  } else if (!privateKey.trim()) {
    helperText = '输入 0x 开头 / 64 位十六进制私钥，或 WIF 私钥。';
  } else if (privateKeyIsWifLike && !privateKeyIsValid) {
    helperTone = 'danger';
    helperText = 'WIF 私钥校验失败，请检查内容是否完整或校验和是否正确。';
  } else if (parsedPrivateKey?.format === 'wif') {
    helperTone = 'success';
    helperText = 'WIF 私钥格式正确，可以直接导入。';
  } else if (privateKeyHasInvalidHexCharacters) {
    helperTone = 'danger';
    helperText = '私钥支持 hex 或 WIF。当前输入既不是合法 hex，也不是合法 WIF。';
  } else if (normalizedPrivateKeyBody.length < 64) {
    helperText = `私钥还差 ${64 - normalizedPrivateKeyBody.length} 位十六进制字符。`;
  } else if (normalizedPrivateKeyBody.length > 64) {
    helperTone = 'danger';
    helperText = '私钥长度超过 64 位，请检查是否粘贴了多余字符。';
  } else if (!privateKeyIsValid) {
    helperTone = 'danger';
    helperText = '私钥格式无效。';
  } else {
    helperTone = 'success';
      helperText = '私钥格式正确，可以直接导入。';
  }

  const canImport =
    mode === 'mnemonic' ? mnemonicChecksumValid : privateKeyIsValid;

  const commitMnemonicState = (nextWords: string[], nextActiveIndex: number) => {
    setMode('mnemonic');
    setPrivateKey('');
    setStarterDraft('');
    setWords(nextWords);
    setActiveWordIndex(Math.min(nextActiveIndex, MAX_WORDS - 1));
    clearTransientState();
  };

  const commitPrivateKeyState = (nextValue: string) => {
    setMode('privateKey');
    setStarterDraft('');
    setPrivateKey(nextValue);
    clearTransientState();
  };

  const applyPastedText = (
    text: string,
    startIndex = 0,
    replaceAll = true
  ): { type: 'mnemonic'; nextIndex: number } | { type: 'privateKey' } | null => {
    const trimmed = text.trim();

    if (!trimmed) {
      setSubmissionError('剪贴板为空。');
      return null;
    }

    const detected = detectImportMode(text);

    if (detected === 'privateKey') {
      commitPrivateKeyState(text);
      return { type: 'privateKey' };
    }

    const tokens = tokenizeMnemonic(text);

    if (tokens.length === 0) {
      setSubmissionError('剪贴板内容无法识别为助记词或私钥。');
      return null;
    }

    const nextIndex = applyMnemonicText(text, startIndex, replaceAll);
    return { type: 'mnemonic', nextIndex };
  };

  const applyMnemonicText = (
    rawText: string,
    startIndex = 0,
    replaceAll = true
  ): number => {
    const tokens = tokenizeMnemonic(rawText);
    const normalized = rawText.replace(/[，、；;。]/g, ' ');
    const endsWithSeparator = /\s$/.test(normalized);
    const nextWords = replaceAll ? [...DEFAULT_WORDS] : [...words];

    if (!replaceAll && tokens.length === 0) {
      nextWords[startIndex] = '';
      commitMnemonicState(nextWords, startIndex);
      return startIndex;
    }

    tokens.slice(0, MAX_WORDS - startIndex).forEach((word, offset) => {
      nextWords[startIndex + offset] = word;
    });

    const lastTokenIndex =
      tokens.length === 0
        ? startIndex
        : Math.min(startIndex + tokens.length - 1, MAX_WORDS - 1);
    const nextActiveIndex =
      tokens.length > 0 && endsWithSeparator
        ? Math.min(lastTokenIndex + 1, MAX_WORDS - 1)
        : lastTokenIndex;

    commitMnemonicState(nextWords, nextActiveIndex);
    return nextActiveIndex;
  };

  const shouldSwitchToPrivateKey = (index: number, rawValue: string) => {
    if (detectImportMode(rawValue) !== 'privateKey') {
      return false;
    }

    return words.every((word, wordIndex) => wordIndex === index || !word);
  };

  const handleMnemonicInputChange = (index: number, rawValue: string) => {
    if (shouldSwitchToPrivateKey(index, rawValue)) {
      commitPrivateKeyState(rawValue);
      return;
    }

    const normalized = sanitizeMnemonicFragment(rawValue);

    if (/\s/.test(normalized)) {
      applyMnemonicText(normalized, index, false);
      return;
    }

    const nextWords = [...words];
    nextWords[index] = sanitizeMnemonicWord(normalized);
    commitMnemonicState(nextWords, index);
  };

  const handleStarterInputChange = (rawValue: string) => {
    if (detectImportMode(rawValue) === 'privateKey') {
      commitPrivateKeyState(rawValue);
      return;
    }

    const normalized = sanitizeMnemonicFragment(rawValue);

    if (/\s/.test(normalized)) {
      const nextIndex = applyMnemonicText(normalized, 0, true);
      focusWord(nextIndex);
      return;
    }

    setMode('mnemonic');
    setPrivateKey('');
    setStarterDraft(sanitizeMnemonicWord(normalized));
    setActiveWordIndex(0);
    clearTransientState();
  };

  const handleStarterPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const text = event.clipboardData.getData('text');
    event.preventDefault();
    const result = applyPastedText(text);

    if (result?.type === 'mnemonic') {
      focusWord(result.nextIndex);
    }
  };

  const handleStarterKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.key === ' ' || event.key === 'Enter') && starterDraft) {
      event.preventDefault();
      const nextWords = [...DEFAULT_WORDS];
      nextWords[0] = starterDraft;
      commitMnemonicState(nextWords, 1);
      focusWord(1);
    }
  };

  const handleMnemonicPaste = (
    index: number,
    event: ClipboardEvent<HTMLInputElement>
  ) => {
    const text = event.clipboardData.getData('text');
    event.preventDefault();
    const tokens = tokenizeMnemonic(text);
    const replaceAll = tokens.length === 12 || tokens.length === 24 || index === 0;
    const result = applyPastedText(text, replaceAll ? 0 : index, replaceAll);

    if (result?.type === 'mnemonic') {
      focusWord(result.nextIndex);
    }
  };

  const handleMnemonicKeyDown = (
    index: number,
    event: KeyboardEvent<HTMLInputElement>
  ) => {
    if ((event.key === ' ' || event.key === 'Enter') && words[index]) {
      event.preventDefault();
      const nextIndex = Math.min(index + 1, MAX_WORDS - 1);
      setActiveWordIndex(nextIndex);
      clearTransientState();
      focusWord(nextIndex);
      return;
    }

    if (event.key === 'Backspace' && !words[index] && index > 0) {
      event.preventDefault();
      const prevIndex = index - 1;
      setActiveWordIndex(prevIndex);
      clearTransientState();
      focusWord(prevIndex);
    }
  };

  const handlePrivateKeyChange = (rawValue: string) => {
    const detected = detectImportMode(rawValue);
    const mnemonicTokens = tokenizeMnemonic(rawValue);

    if (mnemonicTokens.length >= 2 || (detected === 'mnemonic' && /\s/.test(rawValue))) {
      applyMnemonicText(rawValue);
      return;
    }

    if (detected === 'empty') {
      resetEditor();
      return;
    }

    commitPrivateKeyState(rawValue);
  };

  const handleCandidateSelect = (candidate: string) => {
    if (showMnemonicStarter) {
      const nextWords = [...DEFAULT_WORDS];
      nextWords[0] = candidate;
      commitMnemonicState(nextWords, 1);
      focusWord(1);
      return;
    }

    const nextWords = [...words];
    nextWords[activeWordIndex] = candidate;
    const nextIndex = Math.min(activeWordIndex + 1, MAX_WORDS - 1);
    commitMnemonicState(nextWords, nextIndex);
    focusWord(nextIndex);
  };

  const handleImport = () => {
    if (!canImport) {
      return;
    }

    setSubmissionError('');
    setCopyHint('复制地址');

    try {
      if (mode === 'mnemonic') {
        const wallet = Wallet.fromPhrase(mnemonicPhrase);
        setImportResult({ address: wallet.address, mode: 'mnemonic' });
        return;
      }

      if (!parsedPrivateKey) {
        setSubmissionError('私钥格式不正确，无法导入。');
        return;
      }

      const wallet = new Wallet(parsedPrivateKey.normalizedKey);
      setImportResult({ address: wallet.address, mode: 'privateKey' });
    } catch (error) {
      setSubmissionError(
        error instanceof Error ? error.message : '导入失败，请检查输入内容。'
      );
    }
  };

  const handleCopyAddress = async () => {
    if (!importResult) {
      return;
    }

    try {
      await navigator.clipboard.writeText(importResult.address);
      setCopyHint('已复制');
    } catch {
      setCopyHint('复制失败');
    }
  };

  const handlePasteButton = async () => {
    try {
      const text = await navigator.clipboard.readText();
      const result = applyPastedText(text);

      if (result?.type === 'mnemonic') {
        focusWord(result.nextIndex);
      }
    } catch {
      setSubmissionError('无法读取剪贴板，请检查浏览器权限。');
    }
  };

  const detectionText =
    mode === 'privateKey'
      ? '已自动识别为私钥'
      : filledWordCount > 0 || starterDraft
        ? `已自动识别为助记词${mnemonicTargetCount === 24 ? ' · 24 词' : ' · 12 词'}`
        : '输入后自动识别';

  return (
    <main className="app-shell">
      <section className="mobile-page">
        <header className="page-head">
          <div className="eyebrow">Ethereum Wallet Import</div>
          <h1>输入助记词或私钥</h1>
          <p>{detectionText}</p>
        </header>

        <section className="workspace-card">
          <div className="editor-surface">
            {mode === 'privateKey' ? (
              <textarea
                className="private-key-editor"
                value={privateKey}
                onChange={(event) => handlePrivateKeyChange(event.target.value)}
                onPaste={(event) => {
                  event.preventDefault();
                  const text = event.clipboardData.getData('text');
                  const result = applyPastedText(text);

                  if (result?.type === 'mnemonic') {
                    focusWord(result.nextIndex);
                  }
                }}
                placeholder="粘贴 hex / WIF 私钥，或继续输入助记词"
                rows={5}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
            ) : showMnemonicStarter ? (
              <textarea
                ref={(element) => {
                  wordRefs.current[0] = element;
                }}
                className="starter-input"
                value={starterDraft}
                onChange={(event) => handleStarterInputChange(event.target.value)}
                onPaste={(event) => handleStarterPaste(event)}
                onKeyDown={(event) => handleStarterKeyDown(event)}
                onFocus={() => setActiveWordIndex(0)}
                placeholder="从第一个助记词开始输入，或直接粘贴完整内容"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                inputMode="text"
                rows={3}
              />
            ) : (
              <div className="mnemonic-grid">
                {renderedWords.map((word, index) => {
                  const invalid = word.length > 0 && !WORD_SET.has(word);
                  const active = index === activeWordIndex;

                  return (
                    <label
                      key={`${index + 1}`}
                      className={
                        invalid
                          ? 'word-card invalid'
                          : active
                            ? 'word-card active'
                            : 'word-card'
                      }
                    >
                      <span className="word-index">{String(index + 1).padStart(2, '0')}</span>
                      <input
                        ref={(element) => {
                          wordRefs.current[index] = element;
                        }}
                        value={word}
                        onChange={(event) =>
                          handleMnemonicInputChange(index, event.target.value)
                        }
                        onFocus={() => setActiveWordIndex(index)}
                        onPaste={(event) => handleMnemonicPaste(index, event)}
                        onKeyDown={(event) => handleMnemonicKeyDown(index, event)}
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        inputMode="text"
                        placeholder="word"
                        aria-invalid={invalid}
                      />
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {showPasteButton || hasInputContent ? (
            <div className="tool-row">
              {!hasInputContent ? (
                <button type="button" className="tool-button" onClick={handlePasteButton}>
                  粘贴
                </button>
              ) : null}
              {hasInputContent ? (
                <button type="button" className="tool-button" onClick={resetEditor}>
                  清空
                </button>
              ) : null}
            </div>
          ) : null}

          <div
            className={
              helperTone === 'success'
                ? 'helper-line success'
                : helperTone === 'danger'
                  ? 'helper-line danger'
                  : 'helper-line'
            }
          >
            {helperText}
          </div>

          {mode === 'mnemonic' ? (
            <div className="suggestion-rail" aria-label="候选词推荐">
              {candidateWords.length > 0 ? (
                candidateWords.map((candidate) => (
                  <button
                    type="button"
                    key={candidate}
                    className="suggestion-chip"
                    onClick={() => handleCandidateSelect(candidate)}
                  >
                    {candidate}
                  </button>
                ))
              ) : (
                <div className="suggestion-empty">输入字母后，这里会显示匹配候选词。</div>
              )}
            </div>
          ) : null}

          {submissionError ? <div className="error-banner">{submissionError}</div> : null}
        </section>

        <button
          type="button"
          className="confirm-button"
          onClick={handleImport}
          disabled={!canImport}
        >
          确认导入
        </button>

        <section className="result-card">
          <div className="result-label">导入结果</div>
          {importResult ? (
            <>
              <div className="address-box">{importResult.address}</div>
              <div className="result-actions">
                <span className="result-mode">
                  {importResult.mode === 'mnemonic' ? '助记词导入' : '私钥导入'}
                </span>
                <button type="button" className="copy-button" onClick={handleCopyAddress}>
                  {copyHint}
                </button>
              </div>
            </>
          ) : (
            <div className="result-placeholder">
              输入合法内容并点击确认后，这里会显示生成的以太坊地址。
            </div>
          )}
        </section>
      </section>
    </main>
  );
};

export default App;
