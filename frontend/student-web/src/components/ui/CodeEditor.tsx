'use client';

import React, { useRef, useState, useMemo, useCallback, useEffect } from 'react';
import { highlightCode } from '@/lib/codeHighlight';
import {
  getCodeCompletions,
  applyCompletionToCode,
  type CompletionSuggestion,
  type CompletionContext,
  type SuggestionKind,
} from '@/lib/codeAutocomplete';

export { highlightCode };

export interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  language: string;
  fontSize?: 'sm' | 'base' | 'lg';
  placeholder?: string;
  className?: string;
  minLines?: number;
  isWordWrap?: boolean;
  readOnly?: boolean;
  blockExternalPaste?: boolean;
  onBlockedPaste?: (reason: string) => void;
}

const BRACKET_PAIRS: Record<string, string> = {
  '(': ')',
  '[': ']',
  '{': '}',
  '"': '"',
  "'": "'",
  '`': '`',
};

export const CodeEditor: React.FC<CodeEditorProps> = ({
  value,
  onChange,
  language,
  fontSize = 'sm',
  placeholder = '// Write your code here...',
  className = '',
  minLines = 15,
  isWordWrap = true,
  readOnly = false,
  blockExternalPaste = false,
  onBlockedPaste,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const editorWrapRef = useRef<HTMLDivElement>(null);
  const activeItemRef = useRef<HTMLButtonElement>(null);
  const [activeLine, setActiveLine] = useState(1);

  const [completionState, setCompletionState] = useState<{
    open: boolean;
    suggestions: CompletionSuggestion[];
    context: CompletionContext | null;
    selectedIndex: number;
    coords: { top: number; left: number; flipUp: boolean };
  }>({
    open: false,
    suggestions: [],
    context: null,
    selectedIndex: 0,
    coords: { top: 40, left: 16, flipUp: false },
  });

  const closeCompletions = useCallback(() => {
    setCompletionState((prev) => (prev.open ? { ...prev, open: false, suggestions: [] } : prev));
  }, []);

  const computeCaretCoords = useCallback(
    (textarea: HTMLTextAreaElement, cursorPos: number): { top: number; left: number; flipUp: boolean } => {
      const container = editorWrapRef.current;
      if (!container || typeof document === 'undefined') {
        return { top: 40, left: 16, flipUp: false };
      }

      const mirror = document.createElement('div');
      const computed = window.getComputedStyle(textarea);
      mirror.style.position = 'absolute';
      mirror.style.visibility = 'hidden';
      mirror.style.pointerEvents = 'none';
      mirror.style.top = '0';
      mirror.style.left = '-9999px';
      mirror.style.width = `${textarea.clientWidth}px`;
      mirror.style.padding = computed.padding;
      mirror.style.fontFamily = computed.fontFamily;
      mirror.style.fontSize = computed.fontSize;
      mirror.style.lineHeight = computed.lineHeight;
      mirror.style.letterSpacing = computed.letterSpacing;
      mirror.style.tabSize = computed.tabSize;
      mirror.style.whiteSpace = isWordWrap ? 'pre-wrap' : 'pre';
      mirror.style.wordBreak = isWordWrap ? 'break-word' : 'normal';
      mirror.style.overflowWrap = isWordWrap ? 'break-word' : 'normal';

      const textBefore = textarea.value.slice(0, cursorPos);
      mirror.textContent = textBefore;
      const marker = document.createElement('span');
      marker.textContent = '\u200b';
      mirror.appendChild(marker);
      document.body.appendChild(mirror);

      const rawTop = marker.offsetTop - textarea.scrollTop;
      const rawLeft = marker.offsetLeft - textarea.scrollLeft;
      document.body.removeChild(mirror);

      const boxW = container.clientWidth || 400;
      const boxH = container.clientHeight || 320;
      const menuW = Math.min(320, Math.max(240, boxW - 16));
      const estMenuH = 228;
      const clampedLeft = Math.max(8, Math.min(rawLeft, boxW - menuW - 8));
      const flipUp = rawTop + 28 + estMenuH > boxH && rawTop > estMenuH;
      const top = flipUp ? Math.max(6, rawTop - 4) : Math.max(8, Math.min(rawTop + 26, boxH - 48));

      return { top, left: clampedLeft, flipUp };
    },
    [isWordWrap]
  );

  const refreshCompletions = useCallback(
    (codeVal: string, cursorPos: number, manual = false) => {
      const textarea = textareaRef.current;
      const { context, suggestions } = getCodeCompletions(codeVal, cursorPos, language, manual);
      if (!textarea || suggestions.length === 0) {
        closeCompletions();
        return;
      }
      const coords = computeCaretCoords(textarea, context.replaceStart);
      setCompletionState({
        open: true,
        suggestions,
        context,
        selectedIndex: 0,
        coords,
      });
    },
    [language, computeCaretCoords, closeCompletions]
  );

  const acceptSuggestion = useCallback(
    (suggestion: CompletionSuggestion) => {
      const textarea = textareaRef.current;
      const ctx = completionState.context;
      if (!textarea || !ctx) return;

      const currentCode = textarea.value;
      const { nextCode, nextCursor } = applyCompletionToCode(currentCode, suggestion, ctx);
      closeCompletions();
      onChange(nextCode);

      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          textareaRef.current.selectionStart = nextCursor;
          textareaRef.current.selectionEnd = nextCursor;
          const lineNum = (nextCode.substring(0, nextCursor).split('\n')).length;
          setActiveLine(lineNum);
          if (preRef.current) {
            preRef.current.scrollTop = textareaRef.current.scrollTop;
            preRef.current.scrollLeft = textareaRef.current.scrollLeft;
          }
          if (gutterRef.current) {
            gutterRef.current.scrollTop = textareaRef.current.scrollTop;
          }
        }
      });
    },
    [completionState.context, closeCompletions, onChange]
  );

  useEffect(() => {
    if (completionState.open && activeItemRef.current) {
      activeItemRef.current.scrollIntoView({ block: 'nearest' });
    }
  }, [completionState.open, completionState.selectedIndex]);

  useEffect(() => {
    closeCompletions();
  }, [language, closeCompletions]);
  const lastTrustedKeyRef = useRef<{ time: number; key: string; repeat: boolean }>({
    time: 0,
    key: '',
    repeat: false,
  });
  const isComposingRef = useRef(false);
  const typingBurstRef = useRef<{
    times: number[];
    chars: string[];
    rollbackValue: string;
  }>({ times: [], chars: [], rollbackValue: '' });

  const fontSizePx = fontSize === 'sm' ? '13px' : fontSize === 'base' ? '14px' : '16px';
  const lineHeightPx = '24px';
  const monoFontFamily = 'Consolas, Monaco, "Courier New", monospace';

  // Compute lines for line numbers gutter
  const lineCount = useMemo(() => {
    return Math.max((value || '').split('\n').length, minLines);
  }, [value, minLines]);

  // Compute highlighted code
  const highlightedCode = useMemo(() => {
    const html = highlightCode(value || '', language);
    // Append trailing space if code ends with newline so pre doesn't collapse last line
    return (value || '').endsWith('\n') ? html + ' ' : html;
  }, [value, language]);

  // Synchronize scrolling between textarea, pre, and gutter
  const handleScroll = useCallback(() => {
    if (!textareaRef.current) return;
    const { scrollTop, scrollLeft } = textareaRef.current;
    if (preRef.current) {
      preRef.current.scrollTop = scrollTop;
      preRef.current.scrollLeft = scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = scrollTop;
    }
  }, []);

  const updateCursorLine = useCallback(() => {
    if (!textareaRef.current) return;
    const pos = textareaRef.current.selectionStart;
    const currentLine = (value.substring(0, pos).split('\n')).length;
    setActiveLine(currentLine);
  }, [value]);

  // Handle advanced keyboard shortcuts: Indent on Enter, Tab/Shift-Tab, Backspace smart dedent
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    if (readOnly) {
      if (e.key === 'Tab' || e.key === 'Enter' || e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
      }
      return;
    }

    if (blockExternalPaste) {
      if (!e.nativeEvent.isTrusted) {
        e.preventDefault();
        e.stopPropagation();
        onBlockedPaste?.('Automated / synthetic extension keystroke (ForcePaste) blocked.');
        return;
      }
      const lowerKey = (e.key || '').toLowerCase();
      if (
        e.altKey &&
        (lowerKey === 'p' || (e.shiftKey && (lowerKey === 's' || lowerKey === 't')))
      ) {
        e.preventDefault();
        e.stopPropagation();
        onBlockedPaste?.('ForcePaste shortcut blocked in compiler.');
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        lastTrustedKeyRef.current = {
          time: Date.now(),
          key: e.key,
          repeat: e.repeat,
        };
      }
    }

    // Manual IntelliSense trigger: Ctrl + Space
    if (e.ctrlKey && (e.code === 'Space' || e.key === ' ')) {
      e.preventDefault();
      refreshCompletions(textarea.value, textarea.selectionStart, true);
      return;
    }

    // Active IntelliSense Popup Navigation & Acceptance
    if (completionState.open && completionState.suggestions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setCompletionState((prev) => ({
          ...prev,
          selectedIndex: (prev.selectedIndex + 1) % prev.suggestions.length,
        }));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setCompletionState((prev) => ({
          ...prev,
          selectedIndex: (prev.selectedIndex - 1 + prev.suggestions.length) % prev.suggestions.length,
        }));
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        closeCompletions();
        return;
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) {
        e.preventDefault();
        const chosen = completionState.suggestions[completionState.selectedIndex] || completionState.suggestions[0];
        if (chosen) {
          acceptSuggestion(chosen);
        }
        return;
      }
    }

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const val = textarea.value;

    // 1. ENTER KEY: Intelligent Auto-indentation
    if (e.key === 'Enter') {
      e.preventDefault();

      // Find start of current line
      const lineStart = val.lastIndexOf('\n', start - 1) + 1;
      const currentLine = val.substring(lineStart, start);
      const leadingIndent = currentLine.match(/^[ \t]*/)?.[0] || '';

      const trimmedLine = currentLine.trimEnd();
      const opensBlock =
        trimmedLine.endsWith(':') ||
        trimmedLine.endsWith('{') ||
        trimmedLine.endsWith('(') ||
        trimmedLine.endsWith('[');

      const charBefore = val[start - 1];
      const charAfter = val[start];
      const isSplitPair =
        (charBefore === '{' && charAfter === '}') ||
        (charBefore === '(' && charAfter === ')') ||
        (charBefore === '[' && charAfter === ']');

      let insertText = '\n' + leadingIndent;
      let newCursor = start + 1 + leadingIndent.length;

      if (isSplitPair) {
        insertText = '\n' + leadingIndent + '    \n' + leadingIndent;
        newCursor = start + 1 + leadingIndent.length + 4;
      } else if (opensBlock) {
        insertText += '    ';
        newCursor += 4;
      }

      const nextVal = val.substring(0, start) + insertText + val.substring(end);
      onChange(nextVal);

      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.selectionStart = newCursor;
          textareaRef.current.selectionEnd = newCursor;
          updateCursorLine();
          handleScroll();
        }
      });
      return;
    }

    // 2. TAB KEY: Indent / Multi-line indent (4 spaces)
    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();

      if (start === end) {
        // Single cursor: insert 4 spaces
        const nextVal = val.substring(0, start) + '    ' + val.substring(end);
        onChange(nextVal);
        requestAnimationFrame(() => {
          if (textareaRef.current) {
            textareaRef.current.selectionStart = start + 4;
            textareaRef.current.selectionEnd = start + 4;
            handleScroll();
          }
        });
      } else {
        // Multi-line selection: indent all affected lines
        const lineStart = val.lastIndexOf('\n', start - 1) + 1;
        const lineEnd = val.indexOf('\n', end);
        const effectiveEnd = lineEnd === -1 ? val.length : lineEnd;
        const selectedBlock = val.substring(lineStart, effectiveEnd);
        const lines = selectedBlock.split('\n');
        const indented = lines.map((l) => '    ' + l).join('\n');
        const nextVal = val.substring(0, lineStart) + indented + val.substring(effectiveEnd);
        onChange(nextVal);
        requestAnimationFrame(() => {
          if (textareaRef.current) {
            textareaRef.current.selectionStart = lineStart;
            textareaRef.current.selectionEnd = lineStart + indented.length;
            handleScroll();
          }
        });
      }
      return;
    }

    // 3. SHIFT + TAB KEY: Dedent current or selected lines
    if (e.key === 'Tab' && e.shiftKey) {
      e.preventDefault();

      const lineStart = val.lastIndexOf('\n', start - 1) + 1;
      const lineEnd = val.indexOf('\n', end);
      const effectiveEnd = lineEnd === -1 ? val.length : lineEnd;
      const selectedBlock = val.substring(lineStart, effectiveEnd);
      const lines = selectedBlock.split('\n');

      let removedFirst = 0;
      let totalRemoved = 0;

      const dedented = lines
        .map((line, idx) => {
          let toRemove = 0;
          if (line.startsWith('    ')) toRemove = 4;
          else if (line.startsWith('   ')) toRemove = 3;
          else if (line.startsWith('  ')) toRemove = 2;
          else if (line.startsWith(' ') || line.startsWith('\t')) toRemove = 1;

          if (idx === 0) removedFirst = toRemove;
          totalRemoved += toRemove;
          return line.substring(toRemove);
        })
        .join('\n');

      const nextVal = val.substring(0, lineStart) + dedented + val.substring(effectiveEnd);
      onChange(nextVal);

      requestAnimationFrame(() => {
        if (textareaRef.current) {
          const newStart = Math.max(lineStart, start - removedFirst);
          const newEnd = Math.max(newStart, end - totalRemoved);
          textareaRef.current.selectionStart = newStart;
          textareaRef.current.selectionEnd = newEnd;
          handleScroll();
        }
      });
      return;
    }

    // 4. BACKSPACE: Smart dedent if cursor is at a 4-space indentation
    if (e.key === 'Backspace' && !e.shiftKey && !e.ctrlKey && !e.altKey) {
      if (start === end) {
        const lineStart = val.lastIndexOf('\n', start - 1) + 1;
        const beforeCursor = val.substring(lineStart, start);
        // Only spaces before cursor on this line
        if (beforeCursor.length > 0 && /^[ ]+$/.test(beforeCursor)) {
          e.preventDefault();
          const removeCount = beforeCursor.length % 4 === 0 ? 4 : beforeCursor.length % 4;
          const nextVal = val.substring(0, start - removeCount) + val.substring(start);
          onChange(nextVal);
          requestAnimationFrame(() => {
            if (textareaRef.current) {
              textareaRef.current.selectionStart = start - removeCount;
              textareaRef.current.selectionEnd = start - removeCount;
              updateCursorLine();
              handleScroll();
            }
          });
          return;
        }
      }
    }

    // 5. AUTO-CLOSING BRACKETS & QUOTES
    const pair = BRACKET_PAIRS[e.key];
    if (pair) {
      if (start !== end) {
        // Selection wrapping
        e.preventDefault();
        const selected = val.substring(start, end);
        const nextVal = val.substring(0, start) + e.key + selected + pair + val.substring(end);
        onChange(nextVal);
        requestAnimationFrame(() => {
          if (textareaRef.current) {
            textareaRef.current.selectionStart = start + 1;
            textareaRef.current.selectionEnd = end + 1;
            handleScroll();
          }
        });
        return;
      } else if (['"', "'", '`', ')', ']', '}'].includes(e.key) && val[start] === e.key) {
        // Skip over identical closing character
        e.preventDefault();
        requestAnimationFrame(() => {
          if (textareaRef.current) {
            textareaRef.current.selectionStart = start + 1;
            textareaRef.current.selectionEnd = start + 1;
            handleScroll();
          }
        });
        return;
      } else if (['(', '[', '{'].includes(e.key)) {
        // Auto-close opening bracket
        e.preventDefault();
        const nextVal = val.substring(0, start) + e.key + pair + val.substring(start);
        onChange(nextVal);
        requestAnimationFrame(() => {
          if (textareaRef.current) {
            textareaRef.current.selectionStart = start + 1;
            textareaRef.current.selectionEnd = start + 1;
            handleScroll();
          }
        });
        return;
      }
    }
  };

  return (
    <div
      className={`flex-1 flex min-h-0 overflow-hidden bg-[#0D1117] relative dark-scrollbar overscroll-contain ${className}`}
    >
      {/* Line Numbers Gutter */}
      <div
        ref={gutterRef}
        aria-hidden="true"
        className="w-10 sm:w-12 bg-[#090D16] border-r border-slate-800 text-slate-500 font-mono select-none py-3.5 text-right pr-2 overflow-hidden shrink-0 space-y-0 pointer-events-none sm:pointer-events-auto"
        style={{
          fontSize: fontSizePx,
          lineHeight: lineHeightPx,
          fontFamily: monoFontFamily,
        }}
      >
        {Array.from({ length: lineCount }, (_, i) => {
          const num = i + 1;
          const isCurrent = num === activeLine;
          return (
            <div
              key={num}
              className={`h-6 leading-6 transition-colors ${
                isCurrent ? 'text-amber-400 font-bold bg-[#161B22]/70 rounded-xs' : 'text-slate-600'
              }`}
            >
              {num}
            </div>
          );
        })}
      </div>

      {/* Editor Content Area: Syntax Highlight Layer + Interactive Transparent Textarea */}
      <div
        ref={editorWrapRef}
        className="relative flex-1 h-full min-h-0 overflow-hidden cursor-text overscroll-contain"
      >
        {/* Syntax Highlighted Render (Underneath) */}
        <pre
          ref={preRef}
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 select-none m-0 font-mono leading-6 ${
            isWordWrap ? 'whitespace-pre-wrap break-words overflow-hidden' : 'whitespace-pre overflow-hidden'
          }`}
          style={{
            padding: '14px',
            paddingRight: isWordWrap ? '14px' : '64px',
            fontSize: fontSizePx,
            lineHeight: lineHeightPx,
            fontFamily: monoFontFamily,
            letterSpacing: '0px',
            wordSpacing: '0px',
            fontVariantLigatures: 'none',
            color: '#F0F6FC',
            tabSize: 4,
          }}
          dangerouslySetInnerHTML={{ __html: highlightedCode }}
        />

        {/* Input Textarea (Overlayed) */}
        <textarea
          ref={textareaRef}
          value={value}
          readOnly={readOnly}
          aria-readonly={readOnly}
          onCompositionStart={() => {
            isComposingRef.current = true;
          }}
          onCompositionEnd={() => {
            isComposingRef.current = false;
          }}
          onPaste={(e) => {
            if (!blockExternalPaste) return;
            e.preventDefault();
            e.stopPropagation();
            onBlockedPaste?.('Clipboard paste blocked in compiler.');
          }}
          onBeforeInput={(e) => {
            if (readOnly) {
              e.preventDefault();
              return;
            }
            if (!blockExternalPaste) return;
            const nativeEv = e.nativeEvent as InputEvent;
            if (!nativeEv.isTrusted) {
              e.preventDefault();
              e.stopPropagation();
              onBlockedPaste?.('Synthetic / ForcePaste input blocked in compiler.');
              return;
            }
            const inputType = nativeEv.inputType || '';
            if (
              inputType === 'insertFromPaste' ||
              inputType === 'insertFromDrop' ||
              inputType === 'insertFromPasteAsQuotation'
            ) {
              e.preventDefault();
              e.stopPropagation();
              onBlockedPaste?.('Clipboard / ForcePaste drop blocked in compiler.');
              return;
            }
            if (!isComposingRef.current && inputType === 'insertText') {
              const insertedLen = nativeEv.data?.length || 0;
              if (insertedLen >= 3) {
                e.preventDefault();
                e.stopPropagation();
                onBlockedPaste?.('ForcePaste / bulk text insertion blocked in compiler.');
                return;
              }
              if (Date.now() - lastTrustedKeyRef.current.time > 350) {
                e.preventDefault();
                e.stopPropagation();
                onBlockedPaste?.('External extension injection without physical key press (ForcePaste) blocked.');
                return;
              }
            }
          }}
          onChange={(e) => {
            if (readOnly) return;
            const nextVal = e.target.value;
            if (blockExternalPaste) {
              if (!e.nativeEvent.isTrusted) {
                e.target.value = value;
                onBlockedPaste?.('Synthetic script / ForcePaste value injection blocked.');
                return;
              }
              const delta = nextVal.length - (value?.length || 0);
              if (delta > 0 && !isComposingRef.current) {
                if (delta >= 3 || Date.now() - lastTrustedKeyRef.current.time > 400) {
                  e.target.value = value;
                  onBlockedPaste?.('ForcePaste / external text injection blocked in compiler.');
                  return;
                }
                if (delta === 1 && !lastTrustedKeyRef.current.repeat) {
                  const now = Date.now();
                  const burst = typingBurstRef.current;
                  if (burst.times.length === 0 || now - burst.times[burst.times.length - 1] > 350) {
                    burst.times = [now];
                    burst.chars = [lastTrustedKeyRef.current.key || 'x'];
                    burst.rollbackValue = value || '';
                  } else {
                    burst.times.push(now);
                    burst.chars.push(lastTrustedKeyRef.current.key || 'x');
                    while (burst.times.length > 0 && now - burst.times[0] > 450) {
                      burst.times.shift();
                      burst.chars.shift();
                    }
                    const distinctCount = new Set(burst.chars).size;
                    if (burst.times.length >= 12 && distinctCount >= 6) {
                      const rollback = burst.rollbackValue;
                      burst.times = [];
                      burst.chars = [];
                      e.target.value = rollback;
                      onChange(rollback);
                      onBlockedPaste?.('Automated clipboard typing (ForcePaste Type-Clipboard) blocked.');
                      return;
                    }
                  }
                }
              }
            }
            onChange(nextVal);
            updateCursorLine();
            const nextCursorPos = e.target.selectionStart ?? nextVal.length;
            refreshCompletions(nextVal, nextCursorPos, false);
          }}
          onKeyDown={handleKeyDown}
          onKeyUp={(e) => {
            updateCursorLine();
            if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
              closeCompletions();
            }
          }}
          onClick={() => {
            updateCursorLine();
            closeCompletions();
          }}
          onBlur={() => {
            setTimeout(() => {
              closeCompletions();
            }, 120);
          }}
          onScroll={() => {
            handleScroll();
            closeCompletions();
          }}
          placeholder={placeholder}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          style={{
            padding: '14px',
            paddingRight: isWordWrap ? '14px' : '64px',
            fontSize: fontSizePx,
            lineHeight: lineHeightPx,
            fontFamily: monoFontFamily,
            letterSpacing: '0px',
            wordSpacing: '0px',
            fontVariantLigatures: 'none',
            color: 'transparent',
            WebkitTextFillColor: 'transparent',
            caretColor: '#58A6FF',
            tabSize: 4,
            colorScheme: 'dark',
            overscrollBehavior: 'contain',
            WebkitOverflowScrolling: 'touch',
          }}
          className={`absolute inset-0 w-full h-full font-mono bg-transparent resize-none outline-none border-none leading-6 select-text selection:bg-[#3760F8]/40 focus:ring-0 focus:outline-none dark-scrollbar overscroll-contain ${
            readOnly ? 'cursor-default' : ''
          } ${
            isWordWrap
              ? 'whitespace-pre-wrap break-words overflow-y-auto overflow-x-hidden'
              : 'whitespace-pre overflow-auto'
          }`}
        />

        {/* Dynamic IntelliSense Suggestions Dropdown */}
        {completionState.open && completionState.suggestions.length > 0 && (
          <div
            style={{
              top: completionState.coords.top,
              left: completionState.coords.left,
              transform: completionState.coords.flipUp ? 'translateY(-100%)' : undefined,
            }}
            className="absolute z-50 w-[275px] sm:w-[325px] bg-[#161B22]/98 backdrop-blur-md border border-slate-700/90 rounded-[10px] shadow-[0_14px_38px_rgba(0,0,0,0.48)] overflow-hidden select-none font-poppins"
          >
            <div className="px-3 py-1.5 bg-[#0D1117]/90 border-b border-slate-800 flex items-center justify-between text-[10px] font-poppins text-slate-400">
              <span className="font-medium text-slate-300">Suggestions</span>
              <span>Click or Enter / Tab</span>
            </div>
            <div className="max-h-52 overflow-y-auto dark-scrollbar py-1">
              {completionState.suggestions.map((item, idx) => {
                const isSelected = idx === completionState.selectedIndex;
                const badgeConfig: Record<SuggestionKind, { text: string; cls: string }> = {
                  method: { text: 'M', cls: 'bg-[#385DF5]/20 text-[#8CA6FF] border-[#385DF5]/40' },
                  property: { text: 'P', cls: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40' },
                  class: { text: 'C', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' },
                  snippet: { text: 'S', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' },
                  variable: { text: 'V', cls: 'bg-purple-500/20 text-purple-300 border-purple-500/40' },
                  keyword: { text: 'K', cls: 'bg-slate-600/30 text-slate-300 border-slate-500/40' },
                };
                const badge = badgeConfig[item.kind];

                return (
                  <button
                    key={`${item.kind}-${item.label}-${idx}`}
                    ref={isSelected ? activeItemRef : undefined}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      acceptSuggestion(item);
                    }}
                    onMouseEnter={() =>
                      setCompletionState((prev) =>
                        prev.selectedIndex === idx ? prev : { ...prev, selectedIndex: idx }
                      )
                    }
                    className={`w-full px-3 py-1.5 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#385DF5]/25 border-l-2 border-[#385DF5]'
                        : 'hover:bg-slate-800/70 border-l-2 border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-5 h-5 rounded-[5px] border text-[10px] font-poppins font-semibold flex items-center justify-center shrink-0 ${badge.cls}`}
                      >
                        {badge.text}
                      </span>
                      <span className="font-poppins text-xs font-medium text-slate-100 truncate">
                        {item.label}
                      </span>
                    </div>
                    {item.detail && (
                      <span className="font-poppins text-[10px] text-slate-400 truncate max-w-[130px] shrink-0">
                        {item.detail}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
