/**
 * Lightweight single-pass syntax highlighter for Python, Java, C#, and JavaScript.
 * Escapes HTML entities before applying token span styling to prevent XSS.
 */

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function highlightCode(code: string, lang: string): string {
  if (!code) return '';
  const l = (lang || 'python').toLowerCase();

  const isPython = l.includes('python') || l === 'py';
  const isJava = l.includes('java') && !l.includes('script');
  const isCSharp = l.includes('csharp') || l.includes('c#') || l === 'cs';

  const commentPattern = isPython ? /#[^\n]*/ : /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)/;

  const stringPattern = isPython
    ? /("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/
    : /(`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/;

  const numberPattern = /\b(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b/;

  let keywordPattern: RegExp;
  if (isPython) {
    keywordPattern = /\b(def|class|import|from|as|return|if|elif|else|for|while|break|continue|try|except|finally|raise|with|pass|lambda|yield|async|await|assert|global|nonlocal|in|is|not|and|or|True|False|None)\b/;
  } else if (isJava) {
    keywordPattern = /\b(public|private|protected|static|final|abstract|class|interface|enum|extends|implements|new|this|super|return|if|else|switch|case|default|break|continue|for|while|do|try|catch|finally|throw|throws|import|package|instanceof|void|int|long|short|byte|float|double|char|boolean|true|false|null)\b/;
  } else if (isCSharp) {
    keywordPattern = /\b(using|namespace|class|struct|interface|enum|public|private|protected|internal|static|readonly|const|override|virtual|abstract|async|await|var|new|this|base|return|if|else|switch|case|default|break|continue|for|foreach|in|while|do|try|catch|finally|throw|void|int|long|short|byte|float|double|decimal|char|bool|string|object|true|false|null)\b/;
  } else {
    keywordPattern = /\b(function|const|let|var|return|if|else|switch|case|default|break|continue|for|while|do|try|catch|finally|throw|class|extends|new|this|super|import|export|from|as|async|await|yield|typeof|instanceof|in|of|void|delete|true|false|null|undefined|NaN)\b/;
  }

  let builtinPattern: RegExp;
  if (isPython) {
    builtinPattern = /\b(print|input|len|range|enumerate|zip|map|filter|list|dict|set|tuple|int|float|str|bool|min|max|sum|abs|round|sorted|open|isinstance|type|sys|os|math)\b/;
  } else if (isJava) {
    builtinPattern = /\b(System|Scanner|Math|String|Integer|Double|Boolean|List|ArrayList|Map|HashMap|Set|HashSet|Arrays|Collections|StringBuilder|Exception|Override|Main|Solution)\b/;
  } else if (isCSharp) {
    builtinPattern = /\b(Console|WriteLine|Write|ReadLine|Math|Convert|List|Dictionary|HashSet|Array|Enumerable|Task|Thread|Exception|Int32|Int64|String|Double|Boolean|Program)\b/;
  } else {
    builtinPattern = /\b(console|log|error|warn|info|Math|JSON|Promise|Array|Object|String|Number|Boolean|Date|RegExp|Set|Map|require|module|exports|process|fs)\b/;
  }

  const classTypePattern = /\b[A-Z][a-zA-Z0-9_]*\b/;
  const funcPattern = /\b([a-zA-Z_][a-zA-Z0-9_]*)(?=\s*\()/;
  const operatorPattern = /[=+\-*/%&|^~<>!?:]+|->|=>/;
  const bracketPattern = /[{}()[\]]/;
  const punctuationPattern = /[.,;]/;
  const identifierPattern = /\b[a-zA-Z_][a-zA-Z0-9_]*\b/;

  const masterRegex = new RegExp(
    [
      `(?<comment>${commentPattern.source})`,
      `(?<string>${stringPattern.source})`,
      `(?<keyword>${keywordPattern.source})`,
      `(?<builtin>${builtinPattern.source})`,
      `(?<classType>${classTypePattern.source})`,
      `(?<func>${funcPattern.source})`,
      `(?<number>${numberPattern.source})`,
      `(?<operator>${operatorPattern.source})`,
      `(?<bracket>${bracketPattern.source})`,
      `(?<punctuation>${punctuationPattern.source})`,
      `(?<identifier>${identifierPattern.source})`,
    ].join('|'),
    'g'
  );

  let lastIndex = 0;
  let html = '';
  let match: RegExpExecArray | null;

  while ((match = masterRegex.exec(code)) !== null) {
    if (match.index > lastIndex) {
      html += `<span style="color: #F0F6FC;">${escapeHtml(code.substring(lastIndex, match.index))}</span>`;
    }
    const val = match[0];
    const groups = match.groups || {};

    if (groups.comment) {
      html += `<span style="color: #8B949E; font-style: italic;">${escapeHtml(val)}</span>`;
    } else if (groups.string) {
      html += `<span style="color: #7EE787;">${escapeHtml(val)}</span>`;
    } else if (groups.keyword) {
      html += `<span style="color: #FF7B72;">${escapeHtml(val)}</span>`;
    } else if (groups.builtin || groups.classType) {
      html += `<span style="color: #FFA657;">${escapeHtml(val)}</span>`;
    } else if (groups.func) {
      html += `<span style="color: #D2A8FF;">${escapeHtml(val)}</span>`;
    } else if (groups.number || groups.operator) {
      html += `<span style="color: #79C0FF;">${escapeHtml(val)}</span>`;
    } else {
      html += `<span style="color: #F0F6FC;">${escapeHtml(val)}</span>`;
    }

    lastIndex = masterRegex.lastIndex;
  }

  if (lastIndex < code.length) {
    html += `<span style="color: #F0F6FC;">${escapeHtml(code.substring(lastIndex))}</span>`;
  }

  return html;
}
