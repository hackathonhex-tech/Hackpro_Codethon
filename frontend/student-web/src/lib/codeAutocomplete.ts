/**
 * Dynamic IDE-style code autocomplete & IntelliSense engine for the assessment compiler.
 * Supports Java, Python, C#, and JavaScript (plus C/C++ fallback) with:
 * - Static class/module member lookup (e.g., System.out., Math., Arrays., Collections., Console.)
 * - Local variable type inference from code (e.g., Scanner sc, List<Integer> list, String s)
 * - Dynamic extraction of user-defined functions, methods, classes, and variables
 * - Prefix filtering & smart cursor placement inside/after parentheses
 */

export type SuggestionKind = 'method' | 'property' | 'class' | 'keyword' | 'snippet' | 'variable';

export interface CompletionSuggestion {
  label: string;
  insertText: string;
  cursorBackOffset?: number;
  kind: SuggestionKind;
  detail?: string;
}

export interface CompletionContext {
  isMemberAccess: boolean;
  receiverChain: string;
  prefix: string;
  replaceStart: number;
  replaceEnd: number;
  inCommentOrString: boolean;
}

export interface CompletionResult {
  context: CompletionContext;
  suggestions: CompletionSuggestion[];
}

type MemberMap = Record<string, CompletionSuggestion[]>;

const m = (label: string, detail = '', hasArgs = true): CompletionSuggestion => ({
  label,
  insertText: `${label}()`,
  cursorBackOffset: hasArgs ? 1 : 0,
  kind: 'method',
  detail: detail || (hasArgs ? '(...)' : '()'),
});

const p = (label: string, detail = ''): CompletionSuggestion => ({
  label,
  insertText: label,
  cursorBackOffset: 0,
  kind: 'property',
  detail,
});

const cls = (label: string, detail = ''): CompletionSuggestion => ({
  label,
  insertText: label,
  cursorBackOffset: 0,
  kind: 'class',
  detail,
});

const kw = (label: string): CompletionSuggestion => ({
  label,
  insertText: label,
  cursorBackOffset: 0,
  kind: 'keyword',
  detail: 'keyword',
});

const snip = (label: string, insertText: string, detail: string, cursorBackOffset = 0): CompletionSuggestion => ({
  label,
  insertText,
  cursorBackOffset,
  kind: 'snippet',
  detail,
});

// ======================== JAVA DEFINITIONS ========================
const JAVA_MEMBERS: MemberMap = {
  'System': [
    p('out', 'PrintStream'),
    p('err', 'PrintStream'),
    p('in', 'InputStream'),
    m('currentTimeMillis', '() -> long', false),
    m('nanoTime', '() -> long', false),
    m('arraycopy', '(src, srcPos, dest, destPos, len)', true),
    m('exit', '(int status)', true),
  ],
  'System.out': [
    m('println', '(x) -> void', true),
    m('print', '(x) -> void', true),
    m('printf', '(String fmt, args...) -> PrintStream', true),
    m('flush', '() -> void', false),
  ],
  'System.err': [
    m('println', '(x) -> void', true),
    m('print', '(x) -> void', true),
    m('printf', '(String fmt, args...) -> PrintStream', true),
  ],
  'Math': [
    m('max', '(a, b)', true),
    m('min', '(a, b)', true),
    m('abs', '(a)', true),
    m('pow', '(double a, double b) -> double', true),
    m('sqrt', '(double a) -> double', true),
    m('cbrt', '(double a) -> double', true),
    m('round', '(double a) -> long', true),
    m('floor', '(double a) -> double', true),
    m('ceil', '(double a) -> double', true),
    m('log', '(double a) -> double', true),
    m('log10', '(double a) -> double', true),
    m('random', '() -> double', false),
    p('PI', 'double'),
    p('E', 'double'),
  ],
  'Arrays': [
    m('sort', '(array) -> void', true),
    m('fill', '(array, val) -> void', true),
    m('copyOf', '(original, newLength)', true),
    m('copyOfRange', '(original, from, to)', true),
    m('binarySearch', '(array, key) -> int', true),
    m('asList', '(T... a) -> List<T>', true),
    m('toString', '(array) -> String', true),
    m('deepToString', '(Object[] a) -> String', true),
    m('equals', '(a, a2) -> boolean', true),
    m('stream', '(array)', true),
  ],
  'Collections': [
    m('sort', '(List<T> list) -> void', true),
    m('reverse', '(List<?> list) -> void', true),
    m('max', '(Collection<T> coll) -> T', true),
    m('min', '(Collection<T> coll) -> T', true),
    m('frequency', '(Collection<?> c, Object o) -> int', true),
    m('binarySearch', '(List<T> list, T key) -> int', true),
    m('swap', '(List<?> list, int i, int j) -> void', true),
    m('shuffle', '(List<?> list) -> void', true),
    m('reverseOrder', '() -> Comparator<T>', false),
    m('emptyList', '() -> List<T>', false),
  ],
  'Integer': [
    m('parseInt', '(String s) -> int', true),
    m('valueOf', '(String s) -> Integer', true),
    m('toString', '(int i) -> String', true),
    m('toBinaryString', '(int i) -> String', true),
    m('bitCount', '(int i) -> int', true),
    m('highestOneBit', '(int i) -> int', true),
    m('compare', '(int x, int y) -> int', true),
    p('MAX_VALUE', 'int (2^31 - 1)'),
    p('MIN_VALUE', 'int (-2^31)'),
  ],
  'Long': [
    m('parseLong', '(String s) -> long', true),
    m('valueOf', '(String s) -> Long', true),
    m('toString', '(long l) -> String', true),
    m('bitCount', '(long i) -> int', true),
    p('MAX_VALUE', 'long'),
    p('MIN_VALUE', 'long'),
  ],
  'Double': [
    m('parseDouble', '(String s) -> double', true),
    m('valueOf', '(String s) -> Double', true),
    m('isNaN', '(double v) -> boolean', true),
    m('compare', '(double d1, double d2) -> int', true),
  ],
  'Character': [
    m('isDigit', '(char ch) -> boolean', true),
    m('isLetter', '(char ch) -> boolean', true),
    m('isLetterOrDigit', '(char ch) -> boolean', true),
    m('isWhitespace', '(char ch) -> boolean', true),
    m('isUpperCase', '(char ch) -> boolean', true),
    m('isLowerCase', '(char ch) -> boolean', true),
    m('toLowerCase', '(char ch) -> char', true),
    m('toUpperCase', '(char ch) -> char', true),
    m('getNumericValue', '(char ch) -> int', true),
  ],
  'StringStatic': [
    m('valueOf', '(val) -> String', true),
    m('format', '(String format, args...) -> String', true),
    m('join', '(delimiter, elements...) -> String', true),
  ],
  'String': [
    m('length', '() -> int', false),
    m('charAt', '(int index) -> char', true),
    m('substring', '(int beginIndex, int endIndex) -> String', true),
    m('indexOf', '(String str) -> int', true),
    m('lastIndexOf', '(String str) -> int', true),
    m('contains', '(CharSequence s) -> boolean', true),
    m('startsWith', '(String prefix) -> boolean', true),
    m('endsWith', '(String suffix) -> boolean', true),
    m('equals', '(Object anObject) -> boolean', true),
    m('equalsIgnoreCase', '(String anotherString) -> boolean', true),
    m('compareTo', '(String anotherString) -> int', true),
    m('toLowerCase', '() -> String', false),
    m('toUpperCase', '() -> String', false),
    m('trim', '() -> String', false),
    m('strip', '() -> String', false),
    m('split', '(String regex) -> String[]', true),
    m('replace', '(target, replacement) -> String', true),
    m('replaceAll', '(String regex, String replacement) -> String', true),
    m('toCharArray', '() -> char[]', false),
    m('isEmpty', '() -> boolean', false),
    m('isBlank', '() -> boolean', false),
    m('repeat', '(int count) -> String', true),
    m('matches', '(String regex) -> boolean', true),
  ],
  'StringBuilder': [
    m('append', '(val) -> StringBuilder', true),
    m('insert', '(int offset, val) -> StringBuilder', true),
    m('delete', '(int start, int end) -> StringBuilder', true),
    m('deleteCharAt', '(int index) -> StringBuilder', true),
    m('replace', '(int start, int end, String str) -> StringBuilder', true),
    m('reverse', '() -> StringBuilder', false),
    m('toString', '() -> String', false),
    m('length', '() -> int', false),
    m('charAt', '(int index) -> char', true),
    m('setCharAt', '(int index, char ch) -> void', true),
    m('substring', '(int start, int end) -> String', true),
  ],
  'List': [
    m('add', '(E element) -> boolean', true),
    m('addAll', '(Collection<? extends E> c) -> boolean', true),
    m('get', '(int index) -> E', true),
    m('set', '(int index, E element) -> E', true),
    m('remove', '(int index | Object o)', true),
    m('size', '() -> int', false),
    m('isEmpty', '() -> boolean', false),
    m('contains', '(Object o) -> boolean', true),
    m('indexOf', '(Object o) -> int', true),
    m('lastIndexOf', '(Object o) -> int', true),
    m('clear', '() -> void', false),
    m('subList', '(int fromIndex, int toIndex) -> List<E>', true),
    m('sort', '(Comparator<? super E> c) -> void', true),
    m('toArray', '() -> Object[]', false),
  ],
  'Map': [
    m('put', '(K key, V value) -> V', true),
    m('get', '(Object key) -> V', true),
    m('getOrDefault', '(Object key, V defaultValue) -> V', true),
    m('containsKey', '(Object key) -> boolean', true),
    m('containsValue', '(Object value) -> boolean', true),
    m('remove', '(Object key) -> V', true),
    m('size', '() -> int', false),
    m('isEmpty', '() -> boolean', false),
    m('keySet', '() -> Set<K>', false),
    m('values', '() -> Collection<V>', false),
    m('entrySet', '() -> Set<Map.Entry<K,V>>', false),
    m('putIfAbsent', '(K key, V value) -> V', true),
    m('computeIfAbsent', '(key, mappingFunction) -> V', true),
    m('clear', '() -> void', false),
  ],
  'Set': [
    m('add', '(E e) -> boolean', true),
    m('remove', '(Object o) -> boolean', true),
    m('contains', '(Object o) -> boolean', true),
    m('size', '() -> int', false),
    m('isEmpty', '() -> boolean', false),
    m('clear', '() -> void', false),
    m('addAll', '(Collection<? extends E> c) -> boolean', true),
  ],
  'Queue': [
    m('offer', '(E e) -> boolean', true),
    m('poll', '() -> E', false),
    m('peek', '() -> E', false),
    m('add', '(E e) -> boolean', true),
    m('remove', '() -> E', false),
    m('size', '() -> int', false),
    m('isEmpty', '() -> boolean', false),
    m('addFirst', '(E e) -> void', true),
    m('addLast', '(E e) -> void', true),
    m('pollFirst', '() -> E', false),
    m('pollLast', '() -> E', false),
    m('peekFirst', '() -> E', false),
    m('peekLast', '() -> E', false),
  ],
  'Stack': [
    m('push', '(E item) -> E', true),
    m('pop', '() -> E', false),
    m('peek', '() -> E', false),
    m('empty', '() -> boolean', false),
    m('isEmpty', '() -> boolean', false),
    m('search', '(Object o) -> int', true),
    m('size', '() -> int', false),
  ],
  'Scanner': [
    m('nextInt', '() -> int', false),
    m('nextLong', '() -> long', false),
    m('nextDouble', '() -> double', false),
    m('next', '() -> String', false),
    m('nextLine', '() -> String', false),
    m('hasNext', '() -> boolean', false),
    m('hasNextInt', '() -> boolean', false),
    m('hasNextLong', '() -> boolean', false),
    m('hasNextLine', '() -> boolean', false),
    m('close', '() -> void', false),
  ],
  'BufferedReader': [
    m('readLine', '() -> String', false),
    m('read', '() -> int', false),
    m('ready', '() -> boolean', false),
    m('close', '() -> void', false),
  ],
  'Array': [
    p('length', 'int'),
    m('clone', '() -> T[]', false),
  ],
  'Object': [
    m('toString', '() -> String', false),
    m('equals', '(Object obj) -> boolean', true),
    m('hashCode', '() -> int', false),
  ],
};

const JAVA_GLOBAL_ITEMS: CompletionSuggestion[] = [
  snip('sout', 'System.out.println()', 'Print line to console', 1),
  snip('System.out.println', 'System.out.println()', 'Print line to stdout', 1),
  snip('System.out.print', 'System.out.print()', 'Print to stdout', 1),
  snip('System.out.printf', 'System.out.printf()', 'Formatted print', 1),
  cls('System', 'java.lang.System'),
  cls('String', 'java.lang.String'),
  cls('StringBuilder', 'java.lang.StringBuilder'),
  cls('Integer', 'java.lang.Integer'),
  cls('Long', 'java.lang.Long'),
  cls('Double', 'java.lang.Double'),
  cls('Character', 'java.lang.Character'),
  cls('Math', 'java.lang.Math'),
  cls('Arrays', 'java.util.Arrays'),
  cls('Collections', 'java.util.Collections'),
  cls('Scanner', 'java.util.Scanner'),
  cls('List', 'java.util.List'),
  cls('ArrayList', 'java.util.ArrayList'),
  cls('LinkedList', 'java.util.LinkedList'),
  cls('Map', 'java.util.Map'),
  cls('HashMap', 'java.util.HashMap'),
  cls('TreeMap', 'java.util.TreeMap'),
  cls('Set', 'java.util.Set'),
  cls('HashSet', 'java.util.HashSet'),
  cls('TreeSet', 'java.util.TreeSet'),
  cls('Queue', 'java.util.Queue'),
  cls('Deque', 'java.util.Deque'),
  cls('ArrayDeque', 'java.util.ArrayDeque'),
  cls('PriorityQueue', 'java.util.PriorityQueue'),
  cls('Stack', 'java.util.Stack'),
  cls('BufferedReader', 'java.io.BufferedReader'),
  cls('InputStreamReader', 'java.io.InputStreamReader'),
  ...[
    'public', 'private', 'protected', 'static', 'final', 'void', 'return',
    'class', 'interface', 'extends', 'implements', 'import', 'new', 'this', 'super',
    'int', 'long', 'double', 'float', 'boolean', 'char', 'byte', 'short',
    'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default', 'break', 'continue',
    'try', 'catch', 'finally', 'throw', 'throws', 'true', 'false', 'null',
  ].map(kw),
];

// ======================== PYTHON DEFINITIONS ========================
const PYTHON_MEMBERS: MemberMap = {
  'sys': [
    p('stdin', 'TextIO'),
    p('stdout', 'TextIO'),
    m('setrecursionlimit', '(limit: int)', true),
    p('maxsize', 'int'),
    m('exit', '(code=0)', true),
  ],
  'sys.stdin': [
    m('read', '() -> str', false),
    m('readline', '() -> str', false),
    m('readlines', '() -> list[str]', false),
  ],
  'math': [
    m('sqrt', '(x) -> float', true),
    m('isqrt', '(n: int) -> int', true),
    m('gcd', '(*integers) -> int', true),
    m('lcm', '(*integers) -> int', true),
    m('ceil', '(x) -> int', true),
    m('floor', '(x) -> int', true),
    m('pow', '(x, y) -> float', true),
    m('fabs', '(x) -> float', true),
    m('factorial', '(n) -> int', true),
    m('comb', '(n, k) -> int', true),
    m('log', '(x, base=e) -> float', true),
    m('log2', '(x) -> float', true),
    p('inf', 'float'),
    p('pi', 'float'),
  ],
  'collections': [
    m('Counter', '(iterable) -> Counter', true),
    m('defaultdict', '(default_factory) -> defaultdict', true),
    m('deque', '(iterable) -> deque', true),
  ],
  'heapq': [
    m('heappush', '(heap, item)', true),
    m('heappop', '(heap)', true),
    m('heapify', '(x)', true),
    m('nlargest', '(n, iterable)', true),
    m('nsmallest', '(n, iterable)', true),
  ],
  'itertools': [
    m('permutations', '(iterable, r=None)', true),
    m('combinations', '(iterable, r)', true),
    m('product', '(*iterables, repeat=1)', true),
    m('accumulate', '(iterable)', true),
  ],
  'list': [
    m('append', '(object) -> None', true),
    m('extend', '(iterable) -> None', true),
    m('insert', '(index, object) -> None', true),
    m('pop', '(index=-1)', true),
    m('remove', '(value) -> None', true),
    m('sort', '(key=None, reverse=False) -> None', true),
    m('reverse', '() -> None', false),
    m('index', '(value) -> int', true),
    m('count', '(value) -> int', true),
    m('copy', '() -> list', false),
    m('clear', '() -> None', false),
  ],
  'str': [
    m('split', '(sep=None) -> list[str]', true),
    m('join', '(iterable) -> str', true),
    m('strip', '(chars=None) -> str', true),
    m('lstrip', '(chars=None) -> str', true),
    m('rstrip', '(chars=None) -> str', true),
    m('replace', '(old, new) -> str', true),
    m('find', '(sub) -> int', true),
    m('rfind', '(sub) -> int', true),
    m('index', '(sub) -> int', true),
    m('count', '(sub) -> int', true),
    m('lower', '() -> str', false),
    m('upper', '() -> str', false),
    m('startswith', '(prefix) -> bool', true),
    m('endswith', '(suffix) -> bool', true),
    m('isdigit', '() -> bool', false),
    m('isalpha', '() -> bool', false),
    m('isalnum', '() -> bool', false),
    m('isspace', '() -> bool', false),
  ],
  'dict': [
    m('get', '(key, default=None)', true),
    m('keys', '() -> dict_keys', false),
    m('values', '() -> dict_values', false),
    m('items', '() -> dict_items', false),
    m('pop', '(key, default)', true),
    m('setdefault', '(key, default=None)', true),
    m('update', '(other) -> None', true),
    m('clear', '() -> None', false),
  ],
  'set': [
    m('add', '(elem) -> None', true),
    m('remove', '(elem) -> None', true),
    m('discard', '(elem) -> None', true),
    m('pop', '()', false),
    m('union', '(*others) -> set', true),
    m('intersection', '(*others) -> set', true),
    m('difference', '(*others) -> set', true),
    m('clear', '() -> None', false),
  ],
  'deque': [
    m('append', '(x)', true),
    m('appendleft', '(x)', true),
    m('pop', '()', false),
    m('popleft', '()', false),
    m('extend', '(iterable)', true),
    m('clear', '()', false),
  ],
};

const PYTHON_GLOBAL_ITEMS: CompletionSuggestion[] = [
  m('print', '(*values, sep=" ", end="\\n")', true),
  m('input', '(prompt="") -> str', true),
  m('len', '(obj) -> int', true),
  m('range', '(start, stop, step)', true),
  m('enumerate', '(iterable, start=0)', true),
  m('zip', '(*iterables)', true),
  m('sorted', '(iterable, key=None, reverse=False)', true),
  m('reversed', '(sequence)', true),
  m('map', '(func, *iterables)', true),
  m('filter', '(func, iterable)', true),
  m('sum', '(iterable, start=0)', true),
  m('min', '(iterable)', true),
  m('max', '(iterable)', true),
  m('abs', '(x)', true),
  m('pow', '(base, exp, mod=None)', true),
  m('round', '(number, ndigits=None)', true),
  m('int', '(x) -> int', true),
  m('float', '(x) -> float', true),
  m('str', '(x) -> str', true),
  m('list', '(iterable) -> list', true),
  m('dict', '(**kwargs) -> dict', true),
  m('set', '(iterable) -> set', true),
  m('tuple', '(iterable) -> tuple', true),
  m('ord', '(c: str) -> int', true),
  m('chr', '(i: int) -> str', true),
  m('isinstance', '(obj, class_or_tuple) -> bool', true),
  m('any', '(iterable) -> bool', true),
  m('all', '(iterable) -> bool', true),
  cls('sys', 'module'),
  cls('math', 'module'),
  cls('collections', 'module'),
  cls('heapq', 'module'),
  cls('itertools', 'module'),
  ...[
    'def', 'class', 'return', 'yield', 'if', 'elif', 'else', 'for', 'while',
    'in', 'not', 'and', 'or', 'is', 'break', 'continue', 'pass', 'import', 'from', 'as',
    'try', 'except', 'finally', 'raise', 'with', 'lambda', 'True', 'False', 'None',
  ].map(kw),
];

// ======================== C# DEFINITIONS ========================
const CSHARP_MEMBERS: MemberMap = {
  'Console': [
    m('WriteLine', '(value) -> void', true),
    m('Write', '(value) -> void', true),
    m('ReadLine', '() -> string', false),
    m('Read', '() -> int', false),
  ],
  'Math': [
    m('Max', '(val1, val2)', true),
    m('Min', '(val1, val2)', true),
    m('Abs', '(value)', true),
    m('Pow', '(double x, double y) -> double', true),
    m('Sqrt', '(double d) -> double', true),
    m('Round', '(double a) -> double', true),
    m('Floor', '(double d) -> double', true),
    m('Ceiling', '(double a) -> double', true),
  ],
  'Array': [
    m('Sort', '(array) -> void', true),
    m('Reverse', '(array) -> void', true),
    m('IndexOf', '(array, value) -> int', true),
    m('Fill', '(array, value) -> void', true),
  ],
  'Convert': [
    m('ToInt32', '(value) -> int', true),
    m('ToInt64', '(value) -> long', true),
    m('ToDouble', '(value) -> double', true),
    m('ToString', '(value) -> string', true),
  ],
  'string': [
    p('Length', 'int'),
    m('Substring', '(int startIndex, int length) -> string', true),
    m('Contains', '(string value) -> bool', true),
    m('IndexOf', '(string value) -> int', true),
    m('Split', '(char[] separator) -> string[]', true),
    m('ToLower', '() -> string', false),
    m('ToUpper', '() -> string', false),
    m('Trim', '() -> string', false),
    m('Replace', '(oldValue, newValue) -> string', true),
    m('ToCharArray', '() -> char[]', false),
  ],
  'List': [
    m('Add', '(T item) -> void', true),
    m('Remove', '(T item) -> bool', true),
    m('RemoveAt', '(int index) -> void', true),
    m('Contains', '(T item) -> bool', true),
    m('Sort', '() -> void', false),
    m('Reverse', '() -> void', false),
    m('Clear', '() -> void', false),
    p('Count', 'int'),
  ],
  'Dictionary': [
    m('Add', '(TKey key, TValue value) -> void', true),
    m('ContainsKey', '(TKey key) -> bool', true),
    m('TryGetValue', '(key, out value) -> bool', true),
    m('Remove', '(TKey key) -> bool', true),
    m('Clear', '() -> void', false),
    p('Count', 'int'),
    p('Keys', 'KeyCollection'),
    p('Values', 'ValueCollection'),
  ],
};

const CSHARP_GLOBAL_ITEMS: CompletionSuggestion[] = [
  snip('cw', 'Console.WriteLine()', 'Write line to console', 1),
  cls('Console', 'System.Console'),
  cls('Math', 'System.Math'),
  cls('Array', 'System.Array'),
  cls('Convert', 'System.Convert'),
  cls('StringBuilder', 'System.Text.StringBuilder'),
  cls('List', 'System.Collections.Generic.List<T>'),
  cls('Dictionary', 'System.Collections.Generic.Dictionary<K,V>'),
  cls('HashSet', 'System.Collections.Generic.HashSet<T>'),
  cls('Queue', 'System.Collections.Generic.Queue<T>'),
  cls('Stack', 'System.Collections.Generic.Stack<T>'),
  ...[
    'using', 'namespace', 'class', 'struct', 'public', 'private', 'static', 'void',
    'return', 'int', 'long', 'double', 'bool', 'char', 'string', 'var', 'new',
    'if', 'else', 'for', 'foreach', 'while', 'switch', 'case', 'break', 'continue',
    'true', 'false', 'null',
  ].map(kw),
];

// ======================== JAVASCRIPT DEFINITIONS ========================
const JS_MEMBERS: MemberMap = {
  'console': [
    m('log', '(...data) -> void', true),
    m('error', '(...data) -> void', true),
    m('warn', '(...data) -> void', true),
  ],
  'Math': [
    m('max', '(...values) -> number', true),
    m('min', '(...values) -> number', true),
    m('abs', '(x: number) -> number', true),
    m('pow', '(x, y) -> number', true),
    m('sqrt', '(x: number) -> number', true),
    m('floor', '(x: number) -> number', true),
    m('ceil', '(x: number) -> number', true),
    m('round', '(x: number) -> number', true),
    m('random', '() -> number', false),
    p('PI', 'number'),
  ],
  'Array': [
    m('from', '(arrayLike, mapFn?) -> Array', true),
    m('isArray', '(arg) -> boolean', true),
    p('length', 'number'),
    m('push', '(...items) -> number', true),
    m('pop', '() -> T', false),
    m('shift', '() -> T', false),
    m('unshift', '(...items) -> number', true),
    m('map', '(callbackfn) -> Array', true),
    m('filter', '(predicate) -> Array', true),
    m('reduce', '(callbackfn, initialValue?)', true),
    m('forEach', '(callbackfn) -> void', true),
    m('find', '(predicate)', true),
    m('some', '(predicate) -> boolean', true),
    m('every', '(predicate) -> boolean', true),
    m('includes', '(searchElement) -> boolean', true),
    m('indexOf', '(searchElement) -> number', true),
    m('slice', '(start?, end?) -> Array', true),
    m('splice', '(start, deleteCount?, ...items)', true),
    m('sort', '(compareFn?) -> Array', true),
    m('reverse', '() -> Array', false),
    m('join', '(separator?) -> string', true),
  ],
  'String': [
    p('length', 'number'),
    m('charAt', '(pos: number) -> string', true),
    m('charCodeAt', '(index: number) -> number', true),
    m('substring', '(start, end?) -> string', true),
    m('slice', '(start?, end?) -> string', true),
    m('split', '(separator) -> string[]', true),
    m('trim', '() -> string', false),
    m('toLowerCase', '() -> string', false),
    m('toUpperCase', '() -> string', false),
    m('includes', '(searchString) -> boolean', true),
    m('indexOf', '(searchString) -> number', true),
    m('replace', '(searchValue, replaceValue) -> string', true),
    m('replaceAll', '(searchValue, replaceValue) -> string', true),
    m('startsWith', '(searchString) -> boolean', true),
    m('endsWith', '(searchString) -> boolean', true),
  ],
  'Object': [
    m('keys', '(o) -> string[]', true),
    m('values', '(o) -> any[]', true),
    m('entries', '(o) -> [string, any][]', true),
    m('assign', '(target, ...sources)', true),
  ],
  'JSON': [
    m('parse', '(text: string) -> any', true),
    m('stringify', '(value) -> string', true),
  ],
  'Map': [
    m('set', '(key, value) -> Map', true),
    m('get', '(key)', true),
    m('has', '(key) -> boolean', true),
    m('delete', '(key) -> boolean', true),
    m('clear', '() -> void', false),
    p('size', 'number'),
  ],
  'Set': [
    m('add', '(value) -> Set', true),
    m('has', '(value) -> boolean', true),
    m('delete', '(value) -> boolean', true),
    m('clear', '() -> void', false),
    p('size', 'number'),
  ],
};

const JS_GLOBAL_ITEMS: CompletionSuggestion[] = [
  snip('clg', 'console.log()', 'Log to console', 1),
  cls('console', 'Console'),
  cls('Math', 'Math'),
  cls('Array', 'Array'),
  cls('Object', 'Object'),
  cls('String', 'String'),
  cls('Number', 'Number'),
  cls('JSON', 'JSON'),
  cls('Map', 'Map'),
  cls('Set', 'Set'),
  m('parseInt', '(string, radix?) -> number', true),
  m('parseFloat', '(string) -> number', true),
  m('isNaN', '(number) -> boolean', true),
  ...[
    'const', 'let', 'var', 'function', 'return', 'async', 'await',
    'if', 'else', 'for', 'while', 'switch', 'case', 'break', 'continue',
    'try', 'catch', 'throw', 'new', 'class', 'true', 'false', 'null', 'undefined',
  ].map(kw),
];

function normalizeLanguage(language: string): 'java' | 'python' | 'csharp' | 'javascript' {
  const l = (language || 'python').toLowerCase();
  if (l.includes('java') && !l.includes('script')) return 'java';
  if (l.includes('csharp') || l.includes('c#') || l === 'cs') return 'csharp';
  if (l.includes('script') || l === 'js' || l === 'ts') return 'javascript';
  return 'python';
}

function isInsideCommentOrString(code: string, cursor: number, lang: 'java' | 'python' | 'csharp' | 'javascript'): boolean {
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < cursor && i < code.length; i++) {
    const ch = code[i];
    const next = code[i + 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inSingle) {
      if (ch === '\\') { i++; continue; }
      if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '\\') { i++; continue; }
      if (ch === '"') inDouble = false;
      continue;
    }
    if (inBacktick) {
      if (ch === '\\') { i++; continue; }
      if (ch === '`') inBacktick = false;
      continue;
    }

    if (lang === 'python') {
      if (ch === '#') { inLineComment = true; continue; }
    } else {
      if (ch === '/' && next === '/') { inLineComment = true; i++; continue; }
      if (ch === '/' && next === '*') { inBlockComment = true; i++; continue; }
      if (ch === '`' && lang === 'javascript') { inBacktick = true; continue; }
    }
    if (ch === "'") { inSingle = true; continue; }
    if (ch === '"') { inDouble = true; continue; }
  }

  return inSingle || inDouble || inBacktick || inLineComment || inBlockComment;
}

export function extractCompletionContext(
  code: string,
  cursor: number,
  language: string
): CompletionContext {
  const normLang = normalizeLanguage(language);
  const safeCursor = Math.max(0, Math.min(cursor, code.length));
  const inCommentOrString = isInsideCommentOrString(code, safeCursor, normLang);

  const lineStart = code.lastIndexOf('\n', safeCursor - 1) + 1;
  const lineBefore = code.slice(lineStart, safeCursor);

  // Match dot member access, e.g. `System.out.pr`, `list.`, `"abc".su`, `arr[0].`
  const memberMatch = lineBefore.match(/((?:"[^"]*"|[A-Za-z_$][A-Za-z0-9_$]*(?:\[[^\]]*\]|\([^)]*\))?(?:\.[A-Za-z_$][A-Za-z0-9_$]*(?:\[[^\]]*\]|\([^)]*\))?)*))\.([A-Za-z0-9_$]*)$/);
  if (memberMatch) {
    const receiverChain = memberMatch[1];
    const prefix = memberMatch[2] || '';
    return {
      isMemberAccess: true,
      receiverChain,
      prefix,
      replaceStart: safeCursor - prefix.length,
      replaceEnd: safeCursor,
      inCommentOrString,
    };
  }

  // Match plain identifier/keyword prefix
  const identMatch = lineBefore.match(/([A-Za-z_$][A-Za-z0-9_$]*)$/);
  if (identMatch) {
    const prefix = identMatch[1];
    return {
      isMemberAccess: false,
      receiverChain: '',
      prefix,
      replaceStart: safeCursor - prefix.length,
      replaceEnd: safeCursor,
      inCommentOrString,
    };
  }

  return {
    isMemberAccess: false,
    receiverChain: '',
    prefix: '',
    replaceStart: safeCursor,
    replaceEnd: safeCursor,
    inCommentOrString,
  };
}

function mapJavaTypeName(rawType: string): string | null {
  const cleaned = rawType.replace(/<[^>]*>/g, '').trim();
  if (cleaned.endsWith('[]')) return 'Array';
  if (/^(ArrayList|LinkedList|List|CopyOnWriteArrayList)$/.test(cleaned)) return 'List';
  if (/^(HashMap|TreeMap|LinkedHashMap|Map|ConcurrentHashMap)$/.test(cleaned)) return 'Map';
  if (/^(HashSet|TreeSet|LinkedHashSet|Set)$/.test(cleaned)) return 'Set';
  if (/^(Queue|Deque|ArrayDeque|PriorityQueue)$/.test(cleaned)) return 'Queue';
  if (cleaned === 'Stack') return 'Stack';
  if (cleaned === 'StringBuilder' || cleaned === 'StringBuffer') return 'StringBuilder';
  if (cleaned === 'String') return 'String';
  if (cleaned === 'Scanner') return 'Scanner';
  if (cleaned === 'BufferedReader') return 'BufferedReader';
  return null;
}

function inferJavaVarTypes(code: string): Record<string, string> {
  const map: Record<string, string> = {};
  // Declarations like: List<Integer> list = new ArrayList<>(); or int[] nums = ...;
  const declRegex = /\b([A-Za-z_][A-Za-z0-9_]*(?:<[^>;\n]+>)?(?:\[\])*)\s+([a-z_$][A-Za-z0-9_$]*)\b/g;
  let match: RegExpExecArray | null;
  while ((match = declRegex.exec(code)) !== null) {
    const mapped = mapJavaTypeName(match[1]);
    if (mapped) {
      map[match[2]] = mapped;
    }
  }
  return map;
}

function inferPythonVarTypes(code: string): Record<string, string> {
  const map: Record<string, string> = {};
  const assignRegex = /\b([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*([^\n]+)/g;
  let match: RegExpExecArray | null;
  while ((match = assignRegex.exec(code)) !== null) {
    const name = match[1];
    const rhs = match[2].trim();
    if (rhs.startsWith('[') || rhs.startsWith('list(')) map[name] = 'list';
    else if (rhs.startsWith('"') || rhs.startsWith("'") || rhs.startsWith('str(') || rhs.startsWith('input(')) map[name] = 'str';
    else if (rhs.startsWith('set(')) map[name] = 'set';
    else if (rhs.startsWith('{')) map[name] = 'dict';
    else if (rhs.startsWith('deque(') || rhs.startsWith('collections.deque(')) map[name] = 'deque';
    else if (rhs.startsWith('Counter(') || rhs.startsWith('defaultdict(') || rhs.startsWith('dict(')) map[name] = 'dict';
  }
  return map;
}

function inferCSharpVarTypes(code: string): Record<string, string> {
  const map: Record<string, string> = {};
  const declRegex = /\b([A-Za-z_][A-Za-z0-9_]*(?:<[^>;\n]+>)?(?:\[\])*)\s+([a-zA-Z_][A-Za-z0-9_]*)\s*(?:=|;|,|\))/g;
  let match: RegExpExecArray | null;
  while ((match = declRegex.exec(code)) !== null) {
    const t = match[1].replace(/<[^>]*>/g, '').trim();
    if (t === 'string' || t === 'String') map[match[2]] = 'string';
    else if (t === 'List') map[match[2]] = 'List';
    else if (t === 'Dictionary') map[match[2]] = 'Dictionary';
  }
  return map;
}

function inferJsVarTypes(code: string): Record<string, string> {
  const map: Record<string, string> = {};
  const assignRegex = /\b(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*([^\n;]+)/g;
  let match: RegExpExecArray | null;
  while ((match = assignRegex.exec(code)) !== null) {
    const name = match[1];
    const rhs = match[2].trim();
    if (rhs.startsWith('[') || rhs.startsWith('Array.')) map[name] = 'Array';
    else if (rhs.startsWith('"') || rhs.startsWith("'") || rhs.startsWith('`')) map[name] = 'String';
    else if (rhs.startsWith('new Map')) map[name] = 'Map';
    else if (rhs.startsWith('new Set')) map[name] = 'Set';
  }
  return map;
}

function extractUserSymbols(
  code: string,
  lang: 'java' | 'python' | 'csharp' | 'javascript',
  excludeWord: string
): CompletionSuggestion[] {
  const seen = new Set<string>();
  const results: CompletionSuggestion[] = [];

  // 1. User-defined methods / functions
  const fnPatterns =
    lang === 'python'
      ? [/\bdef\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/g]
      : lang === 'javascript'
        ? [
            /\bfunction\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(([^)]*)\)/g,
            /\b(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s*)?\(([^)]*)\)\s*=>/g,
          ]
        : [/\b(?:public|private|protected|static|final|\s)+[A-Za-z0-9_<>\[\]]+\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*(?:throws\s+[A-Za-z0-9_,\s]+)?\{/g];

  for (const regex of fnPatterns) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(code)) !== null) {
      const name = match[1];
      const params = (match[2] || '').trim();
      if (!name || name === excludeWord || name === 'main' || name === 'if' || name === 'for' || name === 'while') continue;
      if (!seen.has(name)) {
        seen.add(name);
        results.push({
          label: name,
          insertText: `${name}()`,
          cursorBackOffset: params.length > 0 ? 1 : 0,
          kind: 'method',
          detail: `(${params})`,
        });
      }
    }
  }

  // 2. Identifiers (variables, classes, parameters)
  const wordRegex = /\b([A-Za-z_$][A-Za-z0-9_$]{1,})\b/g;
  let wMatch: RegExpExecArray | null;
  while ((wMatch = wordRegex.exec(code)) !== null) {
    const word = wMatch[1];
    if (!word || word === excludeWord || seen.has(word)) continue;
    if (/^(public|private|protected|static|void|class|import|return|int|long|double|boolean|char|if|else|for|while|def|const|let|var|true|false|null|True|False|None)$/.test(word)) {
      continue;
    }
    seen.add(word);
    results.push({
      label: word,
      insertText: word,
      cursorBackOffset: 0,
      kind: 'variable',
      detail: 'identifier',
    });
  }

  return results;
}

function dedupeAndFilter(items: CompletionSuggestion[], prefix: string, limit = 14): CompletionSuggestion[] {
  const lowerPrefix = prefix.toLowerCase();
  const seen = new Set<string>();
  const exactStart: CompletionSuggestion[] = [];
  const subMatch: CompletionSuggestion[] = [];

  for (const item of items) {
    const key = `${item.kind}:${item.label}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const lowerLabel = item.label.toLowerCase();
    if (!lowerPrefix) {
      exactStart.push(item);
    } else if (lowerLabel.startsWith(lowerPrefix)) {
      exactStart.push(item);
    } else if (lowerLabel.includes(lowerPrefix)) {
      subMatch.push(item);
    }
  }

  // Prefer case-exact prefix start first, then methods/snippets/classes over plain variables
  const rankKind = (k: SuggestionKind) =>
    k === 'snippet' ? 0 : k === 'method' ? 1 : k === 'property' ? 2 : k === 'class' ? 3 : k === 'variable' ? 4 : 5;

  exactStart.sort((a, b) => {
    const aExact = a.label.startsWith(prefix) ? 0 : 1;
    const bExact = b.label.startsWith(prefix) ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;
    return rankKind(a.kind) - rankKind(b.kind) || a.label.localeCompare(b.label);
  });

  subMatch.sort((a, b) => rankKind(a.kind) - rankKind(b.kind) || a.label.localeCompare(b.label));

  return [...exactStart, ...subMatch].slice(0, limit);
}

/**
 * Generates dynamic, language-aware completion suggestions for the given code buffer and cursor position.
 */
export function getCodeCompletions(
  code: string,
  cursor: number,
  language: string,
  manualTrigger = false
): CompletionResult {
  const normLang = normalizeLanguage(language);
  const context = extractCompletionContext(code, cursor, normLang);

  if (context.inCommentOrString && !manualTrigger) {
    return { context, suggestions: [] };
  }

  // Require at least 1 character unless dot access (`.`) or manual Ctrl+Space
  if (!context.isMemberAccess && context.prefix.length < 1 && !manualTrigger) {
    return { context, suggestions: [] };
  }

  if (context.isMemberAccess) {
    const chain = context.receiverChain.trim();
    const baseName = chain.replace(/(\[[^\]]*\]|\([^)]*\))+$/g, '').split('.').pop() || chain;
    let candidates: CompletionSuggestion[] = [];

    if (normLang === 'java') {
      const varTypes = inferJavaVarTypes(code);
      if (JAVA_MEMBERS[chain]) {
        candidates = JAVA_MEMBERS[chain];
      } else if (chain === 'String') {
        candidates = JAVA_MEMBERS.StringStatic;
      } else if (chain.startsWith('"') || chain.endsWith('"')) {
        candidates = JAVA_MEMBERS.String;
      } else if (varTypes[baseName] && JAVA_MEMBERS[varTypes[baseName]]) {
        candidates = JAVA_MEMBERS[varTypes[baseName]];
      } else {
        // Helpful common instance methods fallback
        candidates = [
          ...JAVA_MEMBERS.String,
          ...JAVA_MEMBERS.List,
          ...JAVA_MEMBERS.Map,
          ...JAVA_MEMBERS.Scanner,
          ...JAVA_MEMBERS.Object,
        ];
      }
    } else if (normLang === 'python') {
      const varTypes = inferPythonVarTypes(code);
      if (PYTHON_MEMBERS[chain]) {
        candidates = PYTHON_MEMBERS[chain];
      } else if (chain.startsWith('"') || chain.startsWith("'")) {
        candidates = PYTHON_MEMBERS.str;
      } else if (varTypes[baseName] && PYTHON_MEMBERS[varTypes[baseName]]) {
        candidates = PYTHON_MEMBERS[varTypes[baseName]];
      } else {
        candidates = [
          ...PYTHON_MEMBERS.list,
          ...PYTHON_MEMBERS.str,
          ...PYTHON_MEMBERS.dict,
          ...PYTHON_MEMBERS.set,
        ];
      }
    } else if (normLang === 'csharp') {
      const varTypes = inferCSharpVarTypes(code);
      if (CSHARP_MEMBERS[chain]) {
        candidates = CSHARP_MEMBERS[chain];
      } else if (chain.startsWith('"')) {
        candidates = CSHARP_MEMBERS.string;
      } else if (varTypes[baseName] && CSHARP_MEMBERS[varTypes[baseName]]) {
        candidates = CSHARP_MEMBERS[varTypes[baseName]];
      } else {
        candidates = [
          ...CSHARP_MEMBERS.string,
          ...CSHARP_MEMBERS.List,
          ...CSHARP_MEMBERS.Dictionary,
        ];
      }
    } else {
      const varTypes = inferJsVarTypes(code);
      if (JS_MEMBERS[chain]) {
        candidates = JS_MEMBERS[chain];
      } else if (chain.startsWith('"') || chain.startsWith("'") || chain.startsWith('`')) {
        candidates = JS_MEMBERS.String;
      } else if (varTypes[baseName] && JS_MEMBERS[varTypes[baseName]]) {
        candidates = JS_MEMBERS[varTypes[baseName]];
      } else {
        candidates = [
          ...JS_MEMBERS.Array,
          ...JS_MEMBERS.String,
          ...JS_MEMBERS.Map,
        ];
      }
    }

    return {
      context,
      suggestions: dedupeAndFilter(candidates, context.prefix, 15),
    };
  }

  // Non-dot identifier / keyword / method / snippet suggestions
  const baseGlobals =
    normLang === 'java'
      ? JAVA_GLOBAL_ITEMS
      : normLang === 'python'
        ? PYTHON_GLOBAL_ITEMS
        : normLang === 'csharp'
          ? CSHARP_GLOBAL_ITEMS
          : JS_GLOBAL_ITEMS;

  // Include popular standard methods globally in Java/C#/JS when user types partial method names directly
  const extraCommonMethods =
    normLang === 'java'
      ? [...JAVA_MEMBERS['System.out'], ...JAVA_MEMBERS.Arrays.slice(0, 5), ...JAVA_MEMBERS.Math.slice(0, 6)]
      : [];

  const userSymbols = extractUserSymbols(code, normLang, context.prefix);
  const combined = [...baseGlobals, ...extraCommonMethods, ...userSymbols];

  return {
    context,
    suggestions: dedupeAndFilter(combined, context.prefix, 14),
  };
}

/**
 * Applies a chosen completion suggestion at the active context and returns
 * the updated source code alongside the exact new caret position.
 */
export function applyCompletionToCode(
  code: string,
  suggestion: CompletionSuggestion,
  context: CompletionContext
): { nextCode: string; nextCursor: number } {
  const before = code.slice(0, context.replaceStart);
  const after = code.slice(context.replaceEnd);

  let insertText = suggestion.insertText;
  let backOffset = suggestion.cursorBackOffset ?? 0;

  // Avoid duplicating `()` if user's cursor is already immediately before `(`
  if (insertText.endsWith('()') && after.startsWith('(')) {
    insertText = insertText.slice(0, -2);
    backOffset = 0;
  }

  const nextCode = before + insertText + after;
  const nextCursor = Math.max(0, before.length + insertText.length - backOffset);
  return { nextCode, nextCursor };
}
