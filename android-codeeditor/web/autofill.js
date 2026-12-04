/* Code Studio - auto fill engine: code completion, parameter hints, project symbols and
 * snippet tab stops for 40+ languages. Pure functions (no DOM, no CodeMirror) so the same
 * code runs in the editor and in the node unit tests.
 *
 * Dictionary format per language:
 *   kw   keywords (space separated)
 *   fn   built-in functions, ';' separated; 'name(a, b)' gives a signature, 'name' alone a value
 *   cst  constants, types and modules (space separated)
 *   mem  { object: 'member;member(a)' } members offered after object. / object:: / object->
 *   any  members offered after an unknown object (string, list, map methods...)
 *   parens  false for languages that call functions without parentheses (Haskell, Ruby...)
 *   ci   case-insensitive keywords (SQL, BASIC, Pascal, Fortran, Dockerfile)
 */
(function (root) {
  'use strict';
  var D = {};
  function def(ids, o) { ids.split(' ').forEach(function (id) { D[id] = o; }); return o; }
  function ext(base, o) { var r = {}, k; for (k in base) r[k] = base[k]; for (k in o) r[k] = o[k]; return r; }

  /* ------------------------------------------------------------ dictionaries */
  var PY = def('python', {
    kw: 'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case self',
    fn: 'print(*values, sep=" ", end="\\n");input(prompt="");len(obj);range(start, stop, step);int(x, base=10);float(x);str(obj);bool(x);list(iterable);dict(**kwargs);set(iterable);tuple(iterable);abs(x);round(number, ndigits);min(iterable, key=None);max(iterable, key=None);sum(iterable, start=0);sorted(iterable, key=None, reverse=False);reversed(seq);enumerate(iterable, start=0);zip(*iterables);map(function, iterable);filter(function, iterable);any(iterable);all(iterable);open(file, mode="r", encoding=None);isinstance(obj, classinfo);issubclass(cls, classinfo);type(obj);id(obj);hash(obj);chr(i);ord(c);hex(x);bin(x);oct(x);pow(base, exp, mod=None);divmod(a, b);format(value, format_spec);repr(obj);hasattr(obj, name);getattr(obj, name, default);setattr(obj, name, value);dir(obj);vars(obj);iter(obj);next(iterator, default);super();callable(obj);exec(source);eval(source);globals();locals();help(obj);frozenset(iterable);bytes(source);bytearray(source);slice(start, stop, step);complex(real, imag);object();property(fget, fset);staticmethod(fn);classmethod(fn)',
    cst: 'Exception ValueError TypeError KeyError IndexError ZeroDivisionError RuntimeError StopIteration AttributeError NameError FileNotFoundError ImportError NotImplementedError OverflowError __name__ __main__ __init__ __str__ __repr__ __len__ __eq__ __lt__ __iter__ __next__ __enter__ __exit__ __call__ __getitem__ math random os sys re json time datetime collections itertools functools string statistics heapq bisect dataclasses typing',
    mem: {
      math: 'sqrt(x);pow(x, y);floor(x);ceil(x);trunc(x);fabs(x);factorial(n);gcd(*integers);lcm(*integers);log(x, base);log10(x);log2(x);exp(x);sin(x);cos(x);tan(x);asin(x);acos(x);atan(x);atan2(y, x);hypot(*coordinates);degrees(x);radians(x);isclose(a, b);isqrt(n);comb(n, k);perm(n, k);prod(iterable);pi;e;tau;inf;nan',
      random: 'random();randint(a, b);randrange(start, stop, step);choice(seq);choices(population, k=1);shuffle(x);sample(population, k);uniform(a, b);seed(a=None);gauss(mu, sigma)',
      os: 'getcwd();listdir(path=".");mkdir(path);makedirs(name, exist_ok=False);remove(path);rename(src, dst);getenv(key, default=None);path;environ;sep;system(command)',
      'os.path': 'join(path, *paths);exists(path);isfile(path);isdir(path);basename(p);dirname(p);splitext(p);abspath(p);getsize(path)',
      sys: 'argv;exit(status=0);path;stdin;stdout;stderr;version;platform;maxsize;getrecursionlimit();setrecursionlimit(limit)',
      re: 'match(pattern, string, flags=0);search(pattern, string, flags=0);findall(pattern, string, flags=0);finditer(pattern, string);sub(pattern, repl, string, count=0);split(pattern, string, maxsplit=0);compile(pattern, flags=0);fullmatch(pattern, string);escape(pattern);IGNORECASE;MULTILINE;DOTALL',
      json: 'dumps(obj, indent=None, sort_keys=False);loads(s);dump(obj, fp, indent=None);load(fp)',
      time: 'time();sleep(secs);perf_counter();monotonic();strftime(format, t);localtime(secs)',
      datetime: 'datetime;date;timedelta;now();today();strptime(date_string, format)',
      collections: 'Counter(iterable);defaultdict(default_factory);deque(iterable, maxlen=None);namedtuple(typename, field_names);OrderedDict()',
      itertools: 'permutations(iterable, r=None);combinations(iterable, r);product(*iterables, repeat=1);count(start=0, step=1);cycle(iterable);chain(*iterables);accumulate(iterable);groupby(iterable, key=None);islice(iterable, stop);zip_longest(*iterables)',
      functools: 'reduce(function, iterable, initial);lru_cache(maxsize=128);cache(fn);partial(func, *args);wraps(wrapped)',
      statistics: 'mean(data);median(data);mode(data);stdev(data);variance(data)',
      string: 'ascii_letters;ascii_lowercase;ascii_uppercase;digits;punctuation;whitespace',
      heapq: 'heappush(heap, item);heappop(heap);heapify(x);nlargest(n, iterable);nsmallest(n, iterable)',
      bisect: 'bisect_left(a, x);bisect_right(a, x);insort(a, x)',
    },
    any: 'upper();lower();strip(chars=None);lstrip();rstrip();split(sep=None, maxsplit=-1);join(iterable);replace(old, new, count=-1);find(sub);index(value);count(value);startswith(prefix);endswith(suffix);format(*args, **kwargs);title();capitalize();isdigit();isalpha();isalnum();isspace();zfill(width);center(width);ljust(width);rjust(width);splitlines();encode(encoding="utf-8");append(item);extend(iterable);insert(index, item);pop(index=-1);remove(value);clear();copy();sort(key=None, reverse=False);reverse();keys();values();items();get(key, default=None);update(other);setdefault(key, default);add(item);discard(item);union(*others);intersection(*others);difference(*others)',
  });
  var JS = def('javascript', {
    kw: 'break case catch class const continue debugger default delete do else export extends false finally for function if import in instanceof let new null return super switch this throw true try typeof undefined var void while yield async await of static get set NaN Infinity',
    fn: 'input(prompt);prompt(message);alert(message);parseInt(string, radix);parseFloat(string);isNaN(value);isFinite(value);setTimeout(callback, ms);setInterval(callback, ms);clearTimeout(id);clearInterval(id);fetch(url, options);String(value);Number(value);Boolean(value);Array(length);Symbol(description);BigInt(value);encodeURIComponent(str);decodeURIComponent(str);structuredClone(value);queueMicrotask(callback)',
    cst: 'console Math JSON Object Array String Number Boolean Date Promise Map Set WeakMap RegExp Error TypeError RangeError Symbol Intl document window localStorage navigator globalThis',
    mem: {
      console: 'log(...data);error(...data);warn(...data);info(...data);table(data);clear();time(label);timeEnd(label);count(label);group(label);groupEnd();assert(condition, ...data);dir(obj)',
      Math: 'abs(x);ceil(x);floor(x);round(x);trunc(x);sqrt(x);cbrt(x);pow(base, exponent);max(...values);min(...values);random();sign(x);sin(x);cos(x);tan(x);atan2(y, x);log(x);log10(x);log2(x);exp(x);hypot(...values);PI;E;SQRT2;LN2',
      JSON: 'stringify(value, replacer, space);parse(text, reviver)',
      Object: 'keys(obj);values(obj);entries(obj);assign(target, ...sources);freeze(obj);fromEntries(entries);create(proto);defineProperty(obj, prop, descriptor);getPrototypeOf(obj);hasOwn(obj, prop)',
      Array: 'isArray(value);from(arrayLike, mapFn);of(...items)',
      Number: 'isInteger(value);isFinite(value);isNaN(value);parseFloat(string);parseInt(string, radix);MAX_SAFE_INTEGER;MIN_SAFE_INTEGER;EPSILON',
      String: 'fromCharCode(...codes);raw(template)',
      Promise: 'all(promises);allSettled(promises);race(promises);any(promises);resolve(value);reject(reason)',
      Date: 'now();parse(dateString);UTC(year, month)',
      document: 'getElementById(id);querySelector(selectors);querySelectorAll(selectors);createElement(tagName);addEventListener(type, listener);body;title;head',
      localStorage: 'getItem(key);setItem(key, value);removeItem(key);clear()',
    },
    any: 'length;push(...items);pop();shift();unshift(...items);slice(start, end);splice(start, deleteCount, ...items);concat(...items);join(separator);reverse();sort(compareFn);indexOf(searchElement);includes(searchElement);find(predicate);findIndex(predicate);filter(predicate);map(callbackFn);forEach(callbackFn);reduce(callbackFn, initialValue);some(predicate);every(predicate);flat(depth);flatMap(callbackFn);fill(value, start, end);at(index);keys();values();entries();toUpperCase();toLowerCase();trim();trimStart();trimEnd();split(separator, limit);replace(pattern, replacement);replaceAll(pattern, replacement);startsWith(searchString);endsWith(searchString);padStart(targetLength, padString);padEnd(targetLength, padString);repeat(count);charAt(index);charCodeAt(index);substring(start, end);match(regexp);toFixed(digits);toString();then(onFulfilled, onRejected);catch(onRejected);finally(onFinally);get(key);set(key, value);has(key);delete(key);add(value);size;addEventListener(type, listener);textContent;innerHTML;style;classList;appendChild(node);remove();setAttribute(name, value);getAttribute(name);value',
  });
  def('typescript', ext(JS, {
    kw: JS.kw + ' interface type enum implements namespace declare readonly abstract private protected public keyof infer is as unknown never any number string boolean object satisfies',
    cst: JS.cst + ' Partial Required Readonly Record Pick Omit Exclude Extract ReturnType Parameters NonNullable Awaited',
  }));
  var C = def('c', {
    kw: 'auto break case char const continue default do double else enum extern float for goto if inline int long register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while bool true false NULL',
    fn: 'printf(format, ...);scanf(format, ...);puts(s);putchar(c);getchar();fgets(str, n, stream);fprintf(stream, format, ...);sprintf(str, format, ...);snprintf(str, size, format, ...);malloc(size);calloc(nmemb, size);realloc(ptr, size);free(ptr);strlen(s);strcpy(dest, src);strncpy(dest, src, n);strcat(dest, src);strcmp(s1, s2);strncmp(s1, s2, n);strchr(s, c);strstr(haystack, needle);memset(s, c, n);memcpy(dest, src, n);atoi(nptr);atof(nptr);abs(j);exit(status);rand();srand(seed);time(tloc);sqrt(x);pow(x, y);fabs(x);floor(x);ceil(x);sin(x);cos(x);qsort(base, nmemb, size, compar);isdigit(c);isalpha(c);isspace(c);toupper(c);tolower(c);fopen(path, mode);fclose(stream)',
    cst: 'stdio stdlib string math ctype time stdbool include define main EOF stdin stdout stderr size_t FILE RAND_MAX INT_MAX INT_MIN',
    any: '',
  });
  def('cpp', {
    kw: C.kw + ' bool catch class constexpr delete explicit friend mutable namespace new noexcept nullptr operator override private protected public template this throw try typename using virtual auto',
    fn: C.fn + ';getline(is, str);to_string(val);stoi(str);stod(str);swap(a, b);max(a, b);min(a, b)',
    cst: 'std cout cin cerr endl string vector map set unordered_map unordered_set pair tuple queue stack deque priority_queue array iostream algorithm numeric size_t',
    mem: {
      std: 'cout;cin;cerr;endl;string;vector;map;set;unordered_map;unordered_set;pair;tuple;queue;stack;deque;priority_queue;array;make_pair(x, y);sort(first, last);reverse(first, last);max(a, b);min(a, b);swap(a, b);getline(is, str);to_string(val);stoi(str);stod(str);find(first, last, value);count(first, last, value);accumulate(first, last, init);abs(x);begin(c);end(c);setw(n);setprecision(n);fixed',
    },
    any: 'push_back(value);emplace_back(args...);pop_back();size();empty();clear();begin();end();rbegin();rend();front();back();insert(value);erase(pos);find(key);count(key);at(pos);substr(pos, len);length();append(str);c_str();first;second;resize(n);reserve(n);top();push(value);pop()',
  });
  def('java', {
    kw: 'abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for if implements import instanceof int interface long native new null package private protected public return short static super switch synchronized this throw throws transient try void volatile while var record true false',
    fn: '',
    cst: 'String System Math Scanner ArrayList HashMap HashSet LinkedList List Map Set Arrays Collections Integer Double Long Character Boolean StringBuilder Object Exception RuntimeException Random Optional',
    mem: {
      'System.out': 'println(x);print(x);printf(format, args...)',
      System: 'out;in;err;currentTimeMillis();nanoTime();exit(status);arraycopy(src, srcPos, dest, destPos, length)',
      Math: 'abs(a);max(a, b);min(a, b);pow(a, b);sqrt(a);cbrt(a);round(a);floor(a);ceil(a);random();floorDiv(x, y);floorMod(x, y);hypot(x, y);log(a);log10(a);sin(a);cos(a);PI;E',
      Integer: 'parseInt(s);valueOf(i);toString(i);toBinaryString(i);MAX_VALUE;MIN_VALUE',
      Double: 'parseDouble(s);valueOf(d);MAX_VALUE',
      Arrays: 'sort(a);toString(a);fill(a, val);asList(a...);copyOf(original, newLength);stream(array);equals(a, b)',
      Collections: 'sort(list);reverse(list);max(coll);min(coll);shuffle(list);frequency(c, o);unmodifiableList(list)',
      String: 'valueOf(x);format(format, args...);join(delimiter, elements)',
      Character: 'isDigit(ch);isLetter(ch);isWhitespace(ch);toUpperCase(ch);toLowerCase(ch)',
    },
    any: 'nextInt();nextLine();next();nextDouble();hasNext();hasNextInt();hasNextLine();close();add(e);get(index);set(index, element);remove(index);size();isEmpty();contains(o);clear();put(key, value);getOrDefault(key, defaultValue);containsKey(key);keySet();values();entrySet();length();charAt(index);substring(begin, end);equals(obj);equalsIgnoreCase(s);indexOf(str);toUpperCase();toLowerCase();trim();split(regex);toCharArray();append(x);toString();reverse();stream();forEach(action);sort(c);getKey();getValue()',
  });
  def('csharp', {
    kw: 'abstract as base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new null object operator out override params private protected public readonly ref return sbyte sealed short sizeof static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using virtual void volatile while var async await record get set',
    fn: 'nameof(x)',
    cst: 'Console Math String List Dictionary HashSet Array Convert Int32 Double DateTime Exception Linq Enumerable',
    mem: {
      Console: 'WriteLine(value);Write(value);ReadLine();ReadKey();Clear()',
      Math: 'Abs(value);Max(a, b);Min(a, b);Pow(x, y);Sqrt(d);Round(d);Floor(d);Ceiling(d);PI;E',
      Convert: 'ToInt32(value);ToDouble(value);ToString(value);ToBoolean(value)',
      int: 'Parse(s);TryParse(s, out result);MaxValue;MinValue',
      double: 'Parse(s);TryParse(s, out result)',
      string: 'Join(separator, values);IsNullOrEmpty(value);IsNullOrWhiteSpace(value);Format(format, args);Concat(values)',
      Enumerable: 'Range(start, count);Repeat(element, count)',
    },
    any: 'Add(item);Remove(item);RemoveAt(index);Count;Contains(item);Clear();Length;ToUpper();ToLower();Trim();Split(separator);Substring(startIndex, length);Replace(oldValue, newValue);ToString();Where(predicate);Select(selector);OrderBy(keySelector);ToList();ToArray();Sum();Max();Min();First();Any(predicate);All(predicate);ContainsKey(key);TryGetValue(key, out value);Keys;Values;StartsWith(value);EndsWith(value);IndexOf(value)',
  });
  def('go', {
    kw: 'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var true false nil iota',
    fn: 'len(v);cap(v);append(slice, elems...);make(t, size);new(Type);copy(dst, src);delete(m, key);panic(v);recover();print(args...);println(args...);min(x, y);max(x, y)',
    cst: 'int int64 float64 string bool byte rune error fmt strings strconv math sort os bufio errors time main',
    mem: {
      fmt: 'Println(a...);Printf(format, a...);Sprintf(format, a...);Print(a...);Sprint(a...);Scan(a...);Scanln(a...);Scanf(format, a...);Sscanf(str, format, a...);Errorf(format, a...);Fprintln(w, a...)',
      strings: 'Split(s, sep);Join(elems, sep);Contains(s, substr);ToUpper(s);ToLower(s);TrimSpace(s);Trim(s, cutset);Replace(s, old, new, n);ReplaceAll(s, old, new);HasPrefix(s, prefix);HasSuffix(s, suffix);Index(s, substr);Fields(s);Repeat(s, count);Builder',
      strconv: 'Itoa(i);Atoi(s);ParseFloat(s, bitSize);FormatInt(i, base);ParseInt(s, base, bitSize);ParseBool(str)',
      math: 'Sqrt(x);Pow(x, y);Abs(x);Floor(x);Ceil(x);Round(x);Max(x, y);Min(x, y);Mod(x, y);Inf(sign);Pi;E;MaxInt;MinInt',
      sort: 'Ints(x);Strings(x);Float64s(x);Slice(x, less)',
      os: 'Args;Exit(code);Stdin;Stdout;Stderr;ReadFile(name);Getenv(key)',
      bufio: 'NewScanner(r);NewReader(rd);NewWriter(w);ScanWords;ScanLines',
      errors: 'New(text);Is(err, target);As(err, target)',
      time: 'Now();Since(t);Sleep(d);Second;Millisecond;Duration',
    },
    any: 'Scan();Text();Split(split);ReadString(delim);Error();String();Len();WriteString(s);Flush()',
  });
  def('rust', {
    kw: 'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while',
    fn: 'println!(fmt, args);print!(fmt, args);format!(fmt, args);vec!(elems);panic!(msg);assert!(cond);assert_eq!(left, right);eprintln!(fmt, args);write!(f, fmt);dbg!(expr);Some(value);Ok(value);Err(error)',
    cst: 'i32 i64 u8 u32 u64 usize f32 f64 bool char str String Vec Option Result HashMap HashSet Box None std io',
    mem: {
      io: 'stdin();stdout();Write;Read;BufRead',
      'std.io': 'stdin();stdout();Write;Read;BufRead',
      std: 'io;collections;cmp;fmt',
      String: 'new();from(s);with_capacity(n)',
      Vec: 'new();with_capacity(n)',
      HashMap: 'new()',
      Box: 'new(x)',
    },
    any: 'len();push(value);pop();iter();iter_mut();into_iter();map(f);filter(f);collect();sum();unwrap();expect(msg);unwrap_or(default);is_some();is_none();is_ok();is_err();to_string();trim();split_whitespace();split(pat);parse();read_line(buf);lines();chars();as_str();clone();contains(x);insert(k, v);get(k);entry(key);or_insert(default);sort();sort_by(compare);reverse();enumerate();zip(other);rev();join(sep);to_uppercase();to_lowercase();is_empty();max();min();count();fold(init, f);any(f);all(f);take(n);skip(n);push_str(s)',
  });
  def('lua', {
    kw: 'and break do else elseif end false for function goto if in local nil not or repeat return then true until while',
    fn: 'print(...);input(prompt);pairs(t);ipairs(t);tostring(v);tonumber(e, base);type(v);select(index, ...);error(message, level);assert(v, message);pcall(f, ...);xpcall(f, msgh, ...);setmetatable(table, metatable);getmetatable(object);rawget(table, index);rawset(table, index, value);require(modname);next(table, index)',
    cst: 'string table math io os coroutine utf8 _G _VERSION',
    mem: {
      string: 'format(formatstring, ...);len(s);sub(s, i, j);upper(s);lower(s);rep(s, n, sep);reverse(s);byte(s, i);char(...);find(s, pattern, init, plain);match(s, pattern, init);gmatch(s, pattern);gsub(s, pattern, repl, n)',
      table: 'insert(list, pos, value);remove(list, pos);concat(list, sep, i, j);sort(list, comp);unpack(list, i, j);pack(...)',
      math: 'abs(x);ceil(x);floor(x);sqrt(x);max(x, ...);min(x, ...);random(m, n);randomseed(x);fmod(x, y);modf(x);tointeger(x);sin(x);cos(x);exp(x);log(x, base);huge;pi;maxinteger',
      io: 'read(format);write(...);lines(filename)',
      os: 'time(table);clock();date(format, time);getenv(varname);exit(code)',
    },
    any: 'len();sub(i, j);upper();lower();format(...);find(pattern);gsub(pattern, repl);match(pattern);gmatch(pattern);rep(n);byte(i)',
    ops: '\\.|:',
  });
  def('kotlin', {
    kw: 'as break class continue do else false for fun if in interface is null object package return super this throw true try typealias val var when while by catch constructor data enum finally import init inner internal lateinit open override private protected public sealed suspend companion abstract',
    fn: 'println(message);print(message);readLine();readln();listOf(elements);mutableListOf(elements);mapOf(pairs);mutableMapOf(pairs);setOf(elements);arrayOf(elements);intArrayOf(elements);maxOf(a, b);minOf(a, b);require(value);check(value);repeat(times, action);lazy(initializer);run(block);error(message);TODO(reason)',
    cst: 'Int Long Double Float String Boolean Char Unit Any Nothing List MutableList Map Array Pair Math',
    mem: { Math: 'abs(x);max(a, b);min(a, b);pow(a, b);sqrt(x);PI' },
    any: 'size;length;add(element);remove(element);get(index);contains(element);isEmpty();map(transform);filter(predicate);forEach(action);first();last();sum();sorted();sortedBy(selector);reversed();joinToString(separator);toInt();toDouble();toString();split(delimiters);trim();uppercase();lowercase();indices;count();any(predicate);all(predicate);groupBy(keySelector);toList();toMutableList();substring(startIndex, endIndex);startsWith(prefix);replace(oldValue, newValue);let(block);also(block);apply(block)',
  });
  def('swift', {
    kw: 'associatedtype class deinit enum extension fileprivate func import init inout internal let open operator private protocol public rethrows static struct subscript typealias var break case continue default defer do else fallthrough for guard if in repeat return switch where while as catch false is nil super self Self throw throws true try async await',
    fn: 'print(items, separator, terminator);readLine();min(x, y);max(x, y);abs(x);stride(from, to, by);zip(seq1, seq2);type(of);assert(condition);fatalError(message);precondition(condition)',
    cst: 'Int Double Float String Bool Character Array Dictionary Set Optional',
    any: 'count;isEmpty;append(newElement);insert(newElement, at);remove(at);removeLast();first;last;contains(element);map(transform);filter(isIncluded);reduce(initialResult, nextPartialResult);sorted();reversed();joined(separator);split(separator);uppercased();lowercased();hasPrefix(prefix);hasSuffix(suffix);enumerated();forEach(body);keys;values;description',
  });
  def('ruby', {
    kw: 'BEGIN END alias and begin break case class def defined? do else elsif end ensure false for if in module next nil not or redo rescue retry return self super then true undef unless until when while yield attr_accessor attr_reader require require_relative lambda proc loop',
    fn: 'puts;print;p;gets;rand;sleep;format;Integer;Float;String;Array;raise',
    cst: 'Math String Array Hash Integer Float Struct Comparable Enumerable Kernel STDIN ARGV',
    mem: { Math: 'sqrt;PI;E;sin;cos;log;hypot' },
    any: 'each;map;select;reject;reduce;inject;each_with_index;sort;sort_by;reverse;length;size;first;last;push;pop;shift;include?;join;split;chomp;strip;upcase;downcase;capitalize;to_i;to_f;to_s;to_a;to_sym;empty?;nil?;keys;values;each_pair;times;upto;downto;step;sum;min;max;uniq;flatten;compact;zip;gsub;sub;start_with?;end_with?;count;freeze;tap;then',
    parens: false,
  });
  def('php', {
    kw: 'abstract and array as break callable case catch class clone const continue declare default do echo else elseif empty enddeclare endfor endforeach endif endswitch endwhile extends final finally fn for foreach function global goto if implements include include_once instanceof insteadof interface isset list match namespace new or print private protected public readonly require require_once return static switch throw trait try unset use var while xor yield true false null',
    fn: 'print_r(value);var_dump(value);strlen(string);str_replace(search, replace, subject);strtoupper(string);strtolower(string);substr(string, offset, length);strpos(haystack, needle);explode(separator, string);implode(separator, array);trim(string);count(value);array_push(array, values);array_pop(array);array_map(callback, array);array_filter(array, callback);array_keys(array);array_values(array);in_array(needle, haystack);sort(array);rsort(array);usort(array, callback);array_sum(array);max(values);min(values);round(num, precision);floor(num);ceil(num);abs(num);sqrt(num);rand(min, max);intval(value);floatval(value);is_numeric(value);json_encode(value);json_decode(json, associative);sprintf(format, values);printf(format, values);fgets(stream);readline(prompt);date(format);time();str_repeat(string, times);ucfirst(string);number_format(num, decimals);array_slice(array, offset, length);array_merge(arrays);range(start, end, step);isset(var);unset(var)',
    cst: 'PHP_EOL STDIN PHP_INT_MAX',
  });
  def('perl', {
    kw: 'my our local sub if elsif else unless while until for foreach last next redo return package use require no do eval and or not undef defined die warn',
    fn: 'print;say;chomp;chop;length;substr;index;uc;lc;ucfirst;split;join;push;pop;shift;unshift;sort;reverse;keys;values;each;exists;delete;scalar;sprintf;printf;open;close;abs;int;sqrt;rand;srand;time;localtime;map;grep;ref;bless',
    cst: 'STDIN STDOUT STDERR ARGV ENV strict warnings',
    parens: false,
  });
  def('haskell', {
    kw: 'case class data default deriving do else foreign if import in infix infixl infixr instance let module newtype of then type where qualified as hiding',
    fn: 'putStrLn;putStr;print;getLine;getContents;read;show;map;filter;foldl;foldr;sum;product;length;head;tail;init;last;null;reverse;concat;concatMap;zip;zipWith;take;drop;takeWhile;dropWhile;elem;maximum;minimum;words;unwords;lines;unlines;replicate;iterate;repeat;fst;snd;mapM_;forM_;return;pure;fmap;sequence;interact;div;mod;abs;sqrt;fromIntegral;not;otherwise;compare;max;min;even;odd;id;const;flip;error;lookup;splitAt;span;and;or;any;all',
    cst: 'Int Integer Double Float Bool Char String Maybe Just Nothing Either Left Right IO True False Show Eq Ord Num',
    parens: false,
  });
  def('scala', {
    kw: 'abstract case catch class def do else extends false final finally for if implicit import lazy match new null object override package private protected return sealed super this throw trait try true type val var while with yield given using enum then export',
    fn: 'println(x);print(x);readLine();readInt();require(requirement);assert(assertion);List(elems);Array(elems);Map(elems);Set(elems);Seq(elems);Some(value);Option(x)',
    cst: 'Int Long Double String Boolean Unit Any Nothing List Vector Map Set Option None StdIn math',
    mem: { math: 'sqrt(x);pow(x, y);abs(x);max(x, y);min(x, y);Pi', StdIn: 'readLine();readInt()' },
    any: 'map(f);filter(p);foreach(f);foldLeft(z);reduce(op);sum;max;min;head;tail;length;size;isEmpty;contains(elem);mkString(sep);sorted;sortBy(f);reverse;take(n);drop(n);zip(that);toList;toArray;toInt;toDouble;split(regex);trim;toUpperCase;toLowerCase;getOrElse(default);groupBy(f);count(p);exists(p);forall(p);zipWithIndex;indices',
  });
  def('dart', {
    kw: 'abstract as assert async await break case catch class const continue covariant default deferred do dynamic else enum export extends extension external factory false final finally for Function get hide if implements import in interface is late library mixin new null on operator part required rethrow return sealed set show static super switch sync this throw true try typedef var void while with yield',
    fn: 'print(object);identical(a, b)',
    cst: 'int double num String bool List Map Set Iterable Future Stream Object stdin stdout main',
    mem: { stdin: 'readLineSync()', int: 'parse(source);tryParse(source)', double: 'parse(source);tryParse(source)' },
    any: 'length;add(value);addAll(iterable);remove(value);removeAt(index);contains(element);indexOf(element);isEmpty;isNotEmpty;first;last;map(f);where(test);forEach(action);reduce(combine);fold(initialValue, combine);toList();join(separator);sort(compare);reversed;split(pattern);trim();toUpperCase();toLowerCase();substring(start, end);toString();toStringAsFixed(fractionDigits);keys;values;containsKey(key);putIfAbsent(key, ifAbsent);entries;replaceAll(from, replace);startsWith(pattern);padLeft(width, padding)',
  });
  def('r', {
    kw: 'if else repeat while function for in next break TRUE FALSE NULL Inf NaN NA return',
    fn: 'print(x);cat(..., sep=" ");paste(..., sep=" ");paste0(...);c(...);length(x);seq(from, to, by);rep(x, times);sum(x);mean(x);median(x);sd(x);var(x);max(x);min(x);range(x);round(x, digits);sqrt(x);abs(x);exp(x);log(x);nchar(x);toupper(x);tolower(x);substr(x, start, stop);strsplit(x, split);sprintf(fmt, ...);readline(prompt);readLines(con, n);as.numeric(x);as.integer(x);as.character(x);is.na(x);which(x);sort(x);order(x);rev(x);unique(x);table(x);head(x, n);tail(x, n);list(...);vector(mode, length);matrix(data, nrow, ncol);data.frame(...);apply(X, MARGIN, FUN);lapply(X, FUN);sapply(X, FUN);ifelse(test, yes, no);stop(message);factorial(x);cumsum(x);nrow(x);ncol(x);names(x);summary(object);str(object)',
    cst: 'stdin pi LETTERS letters',
    word: '[A-Za-z_.][\\w.]*',
  });
  def('julia', {
    kw: 'abstract baremodule begin break catch const continue do else elseif end export false finally for function global if import let local macro module quote return struct true try using while mutable where',
    fn: 'println(xs...);print(xs...);readline();parse(T, str);string(xs...);length(x);push!(a, items...);pop!(a);append!(a, b);sum(x);maximum(x);minimum(x);sort(v);sort!(v);reverse(v);map(f, c);filter(f, a);reduce(op, itr);collect(itr);zeros(dims);ones(dims);rand(dims);abs(x);sqrt(x);round(x);floor(x);ceil(x);split(str, dlm);join(strings, delim);uppercase(s);lowercase(s);strip(str);typeof(x);isempty(c);enumerate(iter);zip(iters...);range(start, stop, length);div(x, y);mod(x, y);rem(x, y)',
    cst: 'Int Int64 Float64 String Bool Char Vector Array Dict Set Tuple Nothing nothing missing pi',
  });
  def('pascal', {
    kw: 'and array begin case const div do downto else end file for function goto if in label mod nil not of or packed procedure program record repeat set then to type until var while with uses string integer real boolean char true false',
    fn: 'writeln(args);write(args);readln(args);read(args);length(s);copy(s, index, count);pos(substr, s);inc(x);dec(x);abs(x);sqr(x);sqrt(x);round(x);trunc(x);ord(c);chr(i);upcase(c);random(n);randomize;inttostr(i);strtoint(s);halt',
    cst: 'integer real longint string boolean char byte word sysutils crt',
    ci: true,
  });
  def('fortran', {
    kw: 'program end implicit none integer real double precision complex logical character parameter dimension allocatable if then else elseif endif do enddo while select case contains subroutine function call return module use stop print read write format intent in out inout allocate deallocate exit cycle',
    fn: 'abs(a);sqrt(x);sin(x);cos(x);exp(x);log(x);mod(a, p);max(a1, a2);min(a1, a2);size(array);sum(array);maxval(array);minval(array);int(a);real(a);nint(a);len(string);trim(string);adjustl(string);huge(x);epsilon(x)',
    cst: '',
    ci: true,
  });
  def('erlang', {
    kw: 'after and andalso band begin bnot bor bsl bsr bxor case catch cond div end fun if let not of or orelse receive rem try when xor module export import',
    fn: 'length(List);hd(List);tl(List);element(N, Tuple);atom_to_list(Atom);list_to_integer(String);integer_to_list(Integer);spawn(Fun);self();is_list(Term);is_integer(Term);abs(Number);round(Number);tuple_size(Tuple);halt()',
    cst: 'io lists string maps ok error true false',
    mem: {
      io: 'format(Format, Data);fwrite(Format, Data);get_line(Prompt);read(Prompt)',
      lists: 'map(Fun, List);filter(Pred, List);foldl(Fun, Acc0, List);sum(List);reverse(List);sort(List);seq(From, To);nth(N, List);member(Elem, List);max(List);min(List);append(L1, L2);zip(L1, L2)',
      string: 'split(String, SeparatorList);trim(String);to_upper(String);to_lower(String);length(String)',
      maps: 'get(Key, Map);put(Key, Value, Map);keys(Map);values(Map);new()',
    },
    ops: ':',
  });
  def('elixir', {
    kw: 'def defp defmodule do end fn if else unless case cond with when in and or not true false nil import alias require use receive after try rescue catch raise quote unquote',
    fn: 'length(list);hd(list);tl(list);div(a, b);rem(a, b);abs(number);round(number);spawn(fun);send(dest, msg)',
    cst: 'IO Enum String List Map Integer Float Kernel',
    mem: {
      IO: 'puts(item);write(item);inspect(item);gets(prompt);read(device, line)',
      Enum: 'map(enumerable, fun);filter(enumerable, fun);reduce(enumerable, acc, fun);sum(enumerable);sort(enumerable);reverse(enumerable);count(enumerable);each(enumerable, fun);join(enumerable, joiner);max(enumerable);min(enumerable);take(enumerable, amount);with_index(enumerable);zip(enumerable1, enumerable2);member?(enumerable, element);to_list(enumerable)',
      String: 'split(string, pattern);trim(string);upcase(string);downcase(string);length(string);to_integer(string);to_float(string);reverse(string);contains?(string, contents);replace(subject, pattern, replacement)',
      List: 'first(list);last(list);flatten(list);duplicate(elem, n)',
      Map: 'get(map, key);put(map, key, value);keys(map);values(map);new()',
      Integer: 'parse(binary);to_string(integer)',
    },
  });
  def('d', {
    kw: 'abstract alias align asm assert auto bool break byte case cast catch char class const continue dchar debug default delegate deprecated do double else enum export extern false final finally float for foreach foreach_reverse function goto if immutable import in inout int interface invariant is lazy long mixin module new nothrow null out override package pragma private protected public pure real ref return scope shared short static struct super switch synchronized template this throw true try typeid typeof ubyte uint ulong union unittest ushort version void wchar while with string',
    fn: 'writeln(args);write(args);writefln(fmt, args);readln();format(fmt, args);strip(s);split(s);sort(r);sum(r);iota(end)',
    cst: 'std stdio conv string algorithm array range math',
  });
  def('nim', {
    kw: 'addr and as asm bind block break case cast concept const continue converter defer discard distinct div do elif else end enum except export finally for from func if import in include interface is isnot iterator let macro method mixin mod nil not notin object of or out proc ptr raise ref return shl shr static template try tuple type using var when while xor yield true false',
    fn: 'echo(x);readLine(f);len(x);add(x, y);parseInt(s);parseFloat(s);toUpperAscii(s);split(s, sep);join(a, sep);strip(s);high(x);low(x);inc(x);dec(x);ord(c);chr(i);max(x, y);min(x, y);abs(x);sqrt(x);newSeq(len);toSeq(iter);contains(s, x);repeat(s, n);sum(x);sorted(a);reversed(a)',
    cst: 'int float string bool char seq array tuple strutils sequtils math tables stdin',
  });
  def('zig', {
    kw: 'addrspace align allowzero and anyframe anytype asm async await break callconv catch comptime const continue defer else enum errdefer error export extern fn for if inline linksection noalias noinline nosuspend opaque or orelse packed pub resume return struct suspend switch test threadlocal try union unreachable usingnamespace var volatile while true false null undefined',
    fn: '@import(path);@intCast(int);@as(T, expr);@floatFromInt(int);@intFromFloat(float);@divTrunc(numerator, denominator);@mod(numerator, denominator);@sizeOf(T);@TypeOf(expr);@panic(message)',
    cst: 'std i32 i64 u8 u32 u64 usize f32 f64 bool void anyerror comptime_int',
    mem: {
      std: 'debug;io;mem;fmt;heap;math;ArrayList',
      'std.debug': 'print(fmt, args);assert(ok)',
      'std.io': 'getStdOut();getStdIn()',
      'std.fmt': 'parseInt(T, buf, base);parseFloat(T, buf);allocPrint(allocator, fmt, args)',
      'std.mem': 'eql(T, a, b);split(T, buffer, delimiter);trim(T, slice, values)',
      'std.heap': 'page_allocator;GeneralPurposeAllocator',
    },
    word: '[A-Za-z_@][\\w]*',
  });
  def('ocaml', {
    kw: 'and as assert begin class constraint do done downto else end exception external false for fun function functor if in include inherit initializer lazy let match method module mutable new nonrec object of open or private rec sig struct then to true try type val virtual when while with',
    fn: 'print_string;print_endline;print_int;print_float;print_newline;read_line;read_int;string_of_int;int_of_string;float_of_int;int_of_float;string_of_float;float_of_string;failwith;ignore;fst;snd;abs;sqrt;max;min;not;ref;incr;decr',
    cst: 'int float string bool char list array unit option Some None List String Printf Array Scanf',
    mem: {
      List: 'map;filter;iter;fold_left;fold_right;length;rev;hd;tl;nth;mem;sort;init;concat;append;exists;for_all;assoc',
      String: 'length;concat;sub;uppercase_ascii;lowercase_ascii;split_on_char;trim;get;make;index',
      Printf: 'printf;sprintf', Array: 'make;length;get;set;init;iter;map;to_list;of_list', Scanf: 'scanf',
    },
    parens: false,
  });
  def('fsharp', {
    kw: 'abstract and as assert base begin class default delegate do done downcast downto elif else end exception extern false finally fixed for fun function global if in inherit inline interface internal lazy let match member module mutable namespace new not null of open or override private public rec return select static struct then to true try type upcast use val void when while with yield',
    fn: 'printfn;printf;sprintf;failwith;ignore;int;float;string;abs;sqrt;max;min;fst;snd;id;not;stdin',
    cst: 'int float string bool char unit list array seq option Some None Map Set List Array Seq String Console Math',
    mem: {
      List: 'map;filter;iter;fold;reduce;sum;length;rev;head;tail;sort;sortBy;max;min;init;contains;exists;forall;zip;item;ofArray;toArray;sumBy;averageBy;groupBy;distinct',
      Array: 'map;filter;iter;length;init;zeroCreate;sum;sort;ofList;toList', Seq: 'map;filter;iter;toList;take;skip;sum;length;head;init',
      String: 'Join;concat;length;IsNullOrEmpty;replicate', Console: 'ReadLine();WriteLine(value);Write(value)', Math: 'Sqrt;Abs;Max;Min;Pow;PI',
    },
    parens: false,
  });
  def('groovy', {
    kw: 'abstract as assert boolean break byte case catch char class const continue def default do double else enum extends false final finally float for goto if implements import in instanceof int interface long native new null package private protected public return short static super switch synchronized this throw throws trait transient true try var void volatile while',
    fn: 'println(value);print(value);printf(format, values);sleep(milliseconds)',
    cst: 'String Integer List Map Math System',
    mem: { Math: 'abs(a);max(a, b);min(a, b);pow(a, b);sqrt(a);round(a);PI' },
    any: 'each(closure);eachWithIndex(closure);collect(closure);findAll(closure);find(closure);inject(initial, closure);sum();max();min();size();join(separator);sort();reverse();split(regex);trim();toUpperCase();toLowerCase();toInteger();contains(o);times(closure);upto(to, closure);step(to, step, closure);keySet();values()',
  });
  def('crystal', {
    kw: 'abstract alias annotation as asm begin break case class def do else elsif end ensure enum extend false for fun if in include instance_sizeof is_a? lib macro module next nil of out pointerof private protected require rescue return select self sizeof struct super then true type typeof uninitialized union unless until verbatim when while with yield',
    fn: 'puts;print;p;pp;gets;read_line;sleep;rand;raise',
    cst: 'Int32 Int64 Float64 String Bool Char Array Hash Nil Symbol Tuple STDIN Math',
    any: 'each;map;select;reject;reduce;sum;size;first;last;push;pop;includes?;join;split;strip;upcase;downcase;to_i;to_f;to_s;empty?;times;sort;reverse;uniq;max;min;chars;each_with_index;keys;values',
    parens: false,
  });
  var LISPW = '[A-Za-z_*+!?<>=/][\\w*+!?<>=/.-]*';
  def('lisp', {
    kw: 'defun defvar defparameter defmacro let let* lambda if cond when unless progn loop do dolist dotimes setf setq return quote function and or not t nil case labels flet',
    fn: 'format;print;princ;prin1;terpri;read;read-line;car;cdr;cons;list;append;length;reverse;mapcar;reduce;remove-if;remove-if-not;member;assoc;nth;first;second;rest;last;null;listp;numberp;stringp;equal;eq;eql;apply;funcall;max;min;abs;sqrt;expt;mod;floor;ceiling;round;parse-integer;concatenate;string-upcase;string-downcase;subseq;sort;push;pop;incf;decf;gethash;make-hash-table;vector;aref;make-array;write-line;write-string;evenp;oddp;zerop',
    cst: '', parens: false, word: LISPW,
  });
  def('scheme', {
    kw: 'define lambda let let* letrec if cond case else and or not begin set! quote do delay force',
    fn: 'display;newline;write;read;car;cdr;cadr;cddr;caar;cons;list;length;append;reverse;map;for-each;filter;reduce;fold-left;fold-right;apply;assoc;assq;member;memq;list-ref;list-tail;null?;pair?;list?;number?;string?;symbol?;procedure?;zero?;positive?;negative?;even?;odd?;eq?;eqv?;equal?;abs;quotient;remainder;modulo;max;min;sqrt;expt;exact->inexact;number->string;string->number;string-append;string-length;substring;string=?;string-upcase;symbol->string;vector;make-vector;vector-ref;vector-set!;vector-length;error;values',
    cst: '', parens: false, word: LISPW,
  });
  def('basic', {
    kw: 'REM LET PRINT INPUT LINE IF THEN ELSEIF ELSE ENDIF END SYSTEM STOP FOR TO STEP NEXT WHILE WEND DO LOOP UNTIL EXIT GOTO GOSUB RETURN ON DIM DATA READ RESTORE DEF SWAP RANDOMIZE CLS BEEP SLEEP MOD AND OR XOR NOT',
    fn: 'ABS(x);INT(x);FIX(x);SGN(x);SQR(x);RND();SIN(x);COS(x);TAN(x);ATN(x);LOG(x);EXP(x);LEN(s$);VAL(s$);ASC(s$);LEFT$(s$, n);RIGHT$(s$, n);MID$(s$, start, n);STR$(x);CHR$(code);UCASE$(s$);LCASE$(s$);LTRIM$(s$);RTRIM$(s$);TRIM$(s$);SPACE$(n);STRING$(n, c);INSTR(s$, find$);HEX$(x);OCT$(x);TIMER;PI;MAX(a, b);MIN(a, b);CINT(x);CDBL(x);CLNG(x)',
    cst: '', ci: true, word: '[A-Za-z_][\\w]*\\$?',
  });
  def('shell', {
    kw: 'if then elif else fi for in do done while until case esac function return local export select time',
    fn: 'echo;printf;pwd;cd;ls;mkdir;rmdir;touch;cat;tac;rev;rm;cp;mv;head;tail;wc;grep;egrep;sort;uniq;tr;cut;paste;tee;seq;date;expr;test;read;readonly;unset;declare;let;set;shift;env;printenv;exit;break;continue;sleep;clear;basename;dirname;realpath;find;tree;sed;awk;xargs;yes;nl;fold;factor;bc;type;which;source;sh;bash;whoami;hostname;uname;history;md5sum;help;true;false',
    cst: 'HOME PWD PATH USER RANDOM OLDPWD',
    parens: false, word: '[A-Za-z_][\\w-]*',
  });
  def('sql', {
    kw: 'SELECT FROM WHERE INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE DROP ALTER ADD COLUMN INDEX VIEW PRIMARY KEY FOREIGN REFERENCES NOT NULL UNIQUE DEFAULT AUTOINCREMENT INTEGER TEXT REAL BLOB NUMERIC JOIN INNER LEFT OUTER CROSS ON AS AND OR IN BETWEEN LIKE GLOB IS DISTINCT GROUP BY HAVING ORDER ASC DESC LIMIT OFFSET UNION ALL EXCEPT INTERSECT CASE WHEN THEN ELSE END EXISTS WITH RECURSIVE BEGIN TRANSACTION COMMIT ROLLBACK PRAGMA IF REPLACE CHECK',
    fn: 'COUNT(expr);SUM(expr);AVG(expr);MIN(expr);MAX(expr);ROUND(x, digits);LENGTH(str);UPPER(str);LOWER(str);SUBSTR(str, start, length);TRIM(str);REPLACE(str, from, to);COALESCE(x, y);IFNULL(x, y);ABS(x);RANDOM();DATE(timestring);TIME(timestring);DATETIME(timestring);STRFTIME(format, timestring);GROUP_CONCAT(expr, sep);TOTAL(expr);INSTR(str, sub);NULLIF(x, y);PRINTF(format, args);TYPEOF(x)',
    cst: '', ci: true,
  });
  def('css', {
    kw: 'color background background-color border border-radius margin padding display flex grid position top left right bottom width height max-width min-height font-family font-size font-weight line-height text-align justify-content align-items gap box-shadow transition transform opacity overflow cursor z-index none auto block inline-block absolute relative fixed sticky center bold solid transparent inherit important',
    fn: 'rgb(r, g, b);rgba(r, g, b, a);hsl(h, s, l);calc(expression);var(name);url(path);linear-gradient(direction, color1, color2);repeat(count, size);minmax(min, max);translate(x, y);rotate(angle);scale(x)',
    cst: '', word: '[A-Za-z_-][\\w-]*',
  });
  def('html', { kw: 'html head body div span p a img ul ol li h1 h2 h3 h4 table tr td th form input button label select option textarea script style link meta section header footer nav main article canvas class id href src type value style', fn: '', cst: '', word: '[A-Za-z_-][\\w-]*' });
  def('xml', { kw: 'version encoding xmlns', fn: '', cst: '' });
  def('dockerfile', { kw: 'FROM RUN CMD LABEL EXPOSE ENV ADD COPY ENTRYPOINT VOLUME USER WORKDIR ARG ONBUILD STOPSIGNAL HEALTHCHECK SHELL AS', fn: '', cst: '', ci: true, parens: false });
  def('json yaml toml', { kw: 'true false null', fn: '', cst: '', parens: false });
  def('markdown text brainfuck', { kw: '', fn: '', cst: '', parens: false });

  /* ------------------------------------------------- extra snippets per language */
  // Merged into the language's own snippets (langs.js). ${placeholder} fields are filled with Tab.
  var EXTRA = {
    javascript: [
      { name: 'while loop', body: 'while (${cond}) {\n  $0\n}\n' },
      { name: 'switch', body: 'switch (${value}) {\n  case ${1}:\n    $0\n    break;\n  default:\n    break;\n}\n' },
      { name: 'map array', body: 'const ${result} = ${items}.map((${item}) => $0);\n' },
    ],
    python: [
      { name: 'main guard', body: 'def main():\n    $0\n\n\nif __name__ == "__main__":\n    main()\n' },
      { name: 'list comprehension', body: '${result} = [${x} for ${x} in ${items}]\n$0' },
      { name: 'dict loop', body: 'for ${key}, ${value} in ${mapping}.items():\n    $0\n' },
    ],
    c: [{ name: 'switch', body: 'switch (${value}) {\n  case ${1}:\n    $0\n    break;\n  default:\n    break;\n}\n' }],
    cpp: [
      { name: 'for each', body: 'for (auto &${x} : ${items}) {\n  $0\n}\n' },
      { name: 'class', body: 'class ${Name} {\npublic:\n  ${Name}() {}\n  $0\n};\n' },
      { name: 'read all ints', body: 'int ${n};\nstd::vector<int> ${v};\nwhile (std::cin >> ${n}) ${v}.push_back(${n});\n$0' },
    ],
    java: [
      { name: 'for each', body: 'for (${String} ${item} : ${items}) {\n  $0\n}\n' },
      { name: 'read line', body: 'String ${line} = sc.nextLine();\n$0' },
    ],
    csharp: [
      { name: 'foreach', body: 'foreach (var ${item} in ${items})\n{\n    $0\n}\n' },
      { name: 'read number', body: 'int ${n} = int.Parse(Console.ReadLine());\n$0' },
    ],
    go: [{ name: 'read input', body: 'reader := bufio.NewScanner(os.Stdin)\nfor reader.Scan() {\n\t${line} := reader.Text()\n\t$0\n}\n' }],
    rust: [{ name: 'read line', body: 'let mut ${line} = String::new();\nstd::io::stdin().read_line(&mut ${line}).unwrap();\n$0' }],
    kotlin: [{ name: 'when', body: 'when (${value}) {\n    ${1} -> $0\n    else -> {}\n}\n' }],
    swift: [
      { name: 'func', body: 'func ${name}(${param}: ${Int}) -> ${Int} {\n    $0\n}\n' },
      { name: 'for in', body: 'for ${item} in ${items} {\n    $0\n}\n' },
      { name: 'if let', body: 'if let ${value} = ${optional} {\n    $0\n}\n' },
    ],
    ruby: [
      { name: 'each', body: '${items}.each do |${item}|\n  $0\nend\n' },
      { name: 'class', body: 'class ${Name}\n  def initialize(${args})\n    $0\n  end\nend\n' },
      { name: 'read line', body: '${name} = gets.chomp\n$0' },
    ],
    php: [
      { name: 'function', body: 'function ${name}(${args}) {\n    $0\n}\n' },
      { name: 'foreach', body: 'foreach (${$items} as ${$item}) {\n    $0\n}\n' },
      { name: 'class', body: 'class ${Name} {\n    public function __construct(${args}) {\n        $0\n    }\n}\n' },
    ],
    perl: [
      { name: 'sub', body: 'sub ${name} {\n    my (${args}) = @_;\n    $0\n}\n' },
      { name: 'foreach', body: 'foreach my ${$item} (${@items}) {\n    $0\n}\n' },
      { name: 'read line', body: 'my ${$line} = <STDIN>;\nchomp ${$line};\n$0' },
    ],
    haskell: [
      { name: 'main', body: 'main :: IO ()\nmain = do\n  $0\n' },
      { name: 'function', body: '${name} :: ${Int} -> ${Int}\n${name} ${x} = $0\n' },
      { name: 'case', body: 'case ${expr} of\n  ${pattern} -> $0\n  _ -> undefined\n' },
    ],
    scala: [
      { name: 'main object', body: 'object ${Main} {\n  def main(args: Array[String]): Unit = {\n    $0\n  }\n}\n' },
      { name: 'def', body: 'def ${name}(${x}: ${Int}): ${Int} = {\n  $0\n}\n' },
      { name: 'match', body: '${value} match {\n  case ${pattern} => $0\n  case _ =>\n}\n' },
    ],
    dart: [
      { name: 'main', body: 'void main() {\n  $0\n}\n' },
      { name: 'function', body: '${int} ${name}(${int} ${x}) {\n  $0\n}\n' },
      { name: 'for in', body: 'for (var ${item} in ${items}) {\n  $0\n}\n' },
    ],
    r: [
      { name: 'function', body: '${name} <- function(${x}) {\n  $0\n}\n' },
      { name: 'for', body: 'for (${i} in ${1:10}) {\n  $0\n}\n' },
      { name: 'read stdin', body: 'con <- file("stdin")\n${lines} <- readLines(con)\nclose(con)\n$0' },
    ],
    julia: [
      { name: 'function', body: 'function ${name}(${x})\n    $0\nend\n' },
      { name: 'for', body: 'for ${i} in ${1:10}\n    $0\nend\n' },
    ],
    pascal: [
      { name: 'program', body: 'program ${Main};\nbegin\n  $0\nend.\n' },
      { name: 'for', body: 'for ${i} := ${1} to ${10} do\nbegin\n  $0\nend;\n' },
      { name: 'procedure', body: 'procedure ${Name}(${x}: integer);\nbegin\n  $0\nend;\n' },
    ],
    fortran: [
      { name: 'program', body: 'program ${main}\n  implicit none\n  $0\nend program ${main}\n' },
      { name: 'do loop', body: 'do ${i} = ${1}, ${10}\n  $0\nend do\n' },
    ],
    erlang: [
      { name: 'function', body: '${name}(${X}) ->\n    $0.\n' },
      { name: 'case', body: 'case ${Expr} of\n    ${Pattern} -> $0\nend' },
    ],
    elixir: [
      { name: 'defmodule', body: 'defmodule ${Main} do\n  def ${run} do\n    $0\n  end\nend\n' },
      { name: 'def', body: 'def ${name}(${args}) do\n  $0\nend\n' },
      { name: 'case', body: 'case ${value} do\n  ${pattern} -> $0\n  _ -> nil\nend\n' },
    ],
    d: [{ name: 'main', body: 'import std.stdio;\n\nvoid main() {\n    $0\n}\n' }, { name: 'foreach', body: 'foreach (${item}; ${items}) {\n    $0\n}\n' }],
    nim: [{ name: 'proc', body: 'proc ${name}(${x}: ${int}): ${int} =\n  $0\n' }, { name: 'for', body: 'for ${i} in ${1}..${10}:\n  $0\n' }],
    zig: [{ name: 'main', body: 'const std = @import("std");\n\npub fn main() !void {\n    $0\n}\n' }, { name: 'for', body: 'for (${items}) |${item}| {\n    $0\n}\n' }],
    ocaml: [{ name: 'let function', body: 'let ${name} ${x} =\n  $0\n' }, { name: 'match', body: 'match ${value} with\n| ${pattern} -> $0\n| _ -> ()\n' }],
    fsharp: [{ name: 'let function', body: 'let ${name} ${x} =\n    $0\n' }, { name: 'match', body: 'match ${value} with\n| ${pattern} -> $0\n| _ -> ()\n' }],
    groovy: [{ name: 'def', body: 'def ${name}(${args}) {\n    $0\n}\n' }, { name: 'each', body: '${items}.each { ${item} ->\n    $0\n}\n' }],
    crystal: [{ name: 'def', body: 'def ${name}(${args})\n  $0\nend\n' }, { name: 'each', body: '${items}.each do |${item}|\n  $0\nend\n' }],
    lisp: [
      { name: 'defun', body: '(defun ${name} (${args})\n  $0)\n' },
      { name: 'let', body: '(let ((${x} ${value}))\n  $0)\n' },
      { name: 'dotimes', body: '(dotimes (${i} ${10})\n  $0)\n' },
    ],
    xml: [{ name: 'element', body: '<${tag}>$0</${tag}>' }, { name: 'declaration', body: '<?xml version="1.0" encoding="UTF-8"?>\n<${root}>\n  $0\n</${root}>\n' }],
    toml: [{ name: 'table', body: '[${section}]\n${key} = "${value}"\n$0' }],
    dockerfile: [{ name: 'node app', body: 'FROM node:${22}-alpine\nWORKDIR /app\nCOPY . .\nRUN npm install\nCMD ["node", "${index.js}"]\n' }, { name: 'python app', body: 'FROM python:${3.12}-slim\nWORKDIR /app\nCOPY . .\nRUN pip install -r requirements.txt\nCMD ["python", "${main.py}"]\n' }],
    json: [{ name: 'key value', body: '"${key}": "${value}"$0' }],
    yaml: [{ name: 'list of mappings', body: '- ${name}: ${value}\n  $0' }],
  };

  /* ------------------------------------------------------------- preparation */
  var PREP = {};
  function splitTop(s) {
    var out = [], depth = 0, cur = '', q = null;
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (q) { cur += c; if (c === q) q = null; continue; }
      if (c === '"' || c === "'") { q = c; cur += c; continue; }
      if (c === '(' || c === '[' || c === '{' || c === '<') depth++;
      else if (c === ')' || c === ']' || c === '}' || c === '>') depth--;
      if (c === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
      cur += c;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }
  function parseEntry(s, memberKind) {
    s = s.trim(); if (!s) return null;
    var m = /^([^(\s]+)\((.*)\)$/.exec(s);
    if (m) return { name: m[1], params: splitTop(m[2]), call: true, kind: memberKind ? 'method' : 'function', sig: m[1] + '(' + m[2] + ')' };
    return { name: s, params: null, call: false, kind: memberKind ? 'property' : 'function', sig: '' };
  }
  function entryMap(str, memberKind) {
    var map = {}, list = [];
    (str || '').split(';').forEach(function (s) { var e = parseEntry(s, memberKind); if (e && !map[e.name]) { map[e.name] = e; list.push(e); } });
    return { map: map, list: list };
  }
  function words(s) { return (s || '').split(/\s+/).filter(Boolean); }
  function prep(id) {
    if (PREP[id]) return PREP[id];
    var d = D[id] || D.text, p = { id: id, parens: d.parens !== false, ci: !!d.ci };
    p.kw = words(d.kw);
    p.fn = entryMap(d.fn, false);
    if (!p.parens) p.fn.list.forEach(function (e) { e.call = false; });
    p.cst = words(d.cst);
    p.mem = {};
    Object.keys(d.mem || {}).forEach(function (k) { p.mem[k] = entryMap(d.mem[k], true); });
    p.any = entryMap(d.any, true);
    p.wordSrc = d.word || '[A-Za-z_$][\\w$]*';
    p.wordRe = new RegExp('(?:' + p.wordSrc + ')$');
    p.ops = d.ops || '\\.|::|->';
    p.kwSet = {}; p.kw.forEach(function (k) { p.kwSet[p.ci ? k.toLowerCase() : k] = 1; });
    PREP[id] = p;
    return p;
  }
  function isKeyword(p, w) { return !!p.kwSet[p.ci ? w.toLowerCase() : w]; }

  /* ---------------------------------------------------------- project symbols */
  var NOT_NAMES = { if: 1, for: 1, while: 1, switch: 1, return: 1, catch: 1, else: 1, sizeof: 1, new: 1, function: 1, elif: 1, until: 1, do: 1, case: 1 };
  function symbols(text, langId) {
    var p = prep(langId), out = [], seen = {};
    var RANK = { function: 3, class: 3, constant: 2, field: 1, variable: 1 };
    function add(name, kind, params, owner) {
      if (!name || name.length < 2 || NOT_NAMES[name] || isKeyword(p, name)) return;
      var key = (owner ? owner + '.' : '') + name, cur = seen[key];
      if (cur) { if (RANK[kind] > RANK[cur.kind]) { cur.kind = kind; cur.params = params || cur.params; } return; }
      var s = { name: name, kind: kind, params: params || null, owner: owner || null };
      seen[key] = s; out.push(s);
    }
    function each(re, fn) { re.lastIndex = 0; var m; var n = 0; while ((m = re.exec(text)) && n++ < 4000) { fn(m); if (m[0] === '') re.lastIndex++; } }
    function params(s) { return s == null ? null : splitTop(s).filter(function (x) { return x; }); }
    if (!text || text.length > 400000) return out;
    var lisp = langId === 'lisp' || langId === 'scheme';
    if (lisp) {
      each(/\((?:define|defun|defmacro)\s+\(?([^\s()]+)\s*([^)]*)\)?/g, function (m) { add(m[1], 'function', params(m[2].trim().split(/\s+/).join(', '))); });
      each(/\((?:defvar|defparameter|define)\s+([^\s()]+)/g, function (m) { add(m[1], 'variable'); });
      return out;
    }
    if (langId === 'sql') {
      each(/create\s+(?:temp\s+|temporary\s+)?(?:table|view)\s+(?:if\s+not\s+exists\s+)?["`[]?([A-Za-z_]\w*)["`\]]?\s*\(([\s\S]*?)\)\s*;/gi, function (m) {
        add(m[1], 'class');
        splitTop(m[2]).forEach(function (col) { var c = /^["`[]?([A-Za-z_]\w*)/.exec(col.trim()); if (c && !/^(primary|foreign|unique|check|constraint)$/i.test(c[1])) { add(c[1], 'field'); add(c[1], 'field', null, m[1]); } });
      });
      return out;
    }
    // functions with parameter lists
    each(/\b(?:def|function|func|fn|fun|sub|proc|procedure|defp?|method|macro)\s+(?:[A-Za-z_][\w]*\.)?([A-Za-z_$][\w$!?]*)\s*(?:<[^>()]*>)?\s*\(([^)]*)\)/g, function (m) { add(m[1], 'function', params(m[2])); });
    each(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:function\s*\*?\s*\(([^)]*)\)|\(([^)]*)\)\s*(?::[^=]+)?=>|([A-Za-z_$][\w$]*)\s*=>)/g, function (m) { add(m[1], 'function', params(m[2] != null ? m[2] : m[3] != null ? m[3] : m[4])); });
    each(/\b(?:local\s+)?([A-Za-z_][\w]*)\s*=\s*function\s*\(([^)]*)\)/g, function (m) { add(m[1], 'function', params(m[2])); });
    each(/^[ \t]*(?:(?:static|inline|public|private|protected|final|virtual|override|extern|const|unsigned|signed|async|abstract|synchronized)\s+)*[A-Za-z_][\w:<>,]*(?:\s*[*&]+\s*|\s+)([A-Za-z_]\w*)\s*\(([^;{}()]*)\)\s*(?:const\s*)?(?:throws\s+[\w, ]+)?\s*\{?\s*$/gm, function (m) {
      if (/^(return|else|new|delete|throw|case|goto)$/.test(m[0].trim().split(/\s+/)[0])) return;
      add(m[1], 'function', params(m[2]));
    });
    each(/^[ \t]*([A-Za-z_]\w*)\s*\(\)\s*\{/gm, function (m) { if (langId === 'shell') add(m[1], 'function', []); });
    each(/^([a-z_]\w*)\s*::/gm, function (m) { if (langId === 'haskell') add(m[1], 'function'); });
    each(/^\s*let\s+(?:rec\s+|mutable\s+)?([a-z_]\w*)((?:\s+[a-z_]\w*)*)\s*=/gm, function (m) { var ps = m[2].trim(); add(m[1], ps ? 'function' : 'variable', ps ? ps.split(/\s+/) : null); });
    // types
    each(/\b(?:class|struct|interface|enum|trait|protocol|record|object|module|defmodule|union|type)\s+([A-Z_a-z][\w.]*)/g, function (m) { var n = m[1].split('.').pop(); if (/^[A-Z]/.test(n) || langId === 'c' || langId === 'cpp') add(n, 'class'); });
    // variables and constants
    each(/#define\s+([A-Za-z_]\w*)/g, function (m) { add(m[1], 'constant'); });
    each(/\b(?:const|let|var|local|val|my|our|auto|dim|global)\s+(?:mut\s+)?\$?([A-Za-z_$][\w$]*)/gi, function (m) { add(m[1], 'variable'); });
    each(/\b(?:int|long|short|char|float|double|bool|boolean|string|String|size_t|unsigned|Integer|Double|var|i32|i64|u64|usize|f64)\s+\**([A-Za-z_]\w*)\s*(?=[=;,)\[]|$)/gm, function (m) { add(m[1], 'variable'); });
    each(/^[ \t]*\$?([A-Za-z_]\w*)(?:\s*,\s*\$?[A-Za-z_]\w*)*\s*(?:\+|-|\*|\/|<-)?=(?!=)/gm, function (m) { add(m[1], 'variable'); });
    each(/\b([A-Za-z_]\w*)\s*:=/g, function (m) { add(m[1], 'variable'); });
    each(/\bfor\s*\(?\s*(?:const\s+|let\s+|var\s+|my\s+|auto\s*&?\s*|int\s+)?\$?([A-Za-z_]\w*)(?:\s*,\s*([A-Za-z_]\w*))?\s+(?:in|of|:)\s/g, function (m) { add(m[1], 'variable'); if (m[2]) add(m[2], 'variable'); });
    each(/\b(?:self|this|@)\.?([A-Za-z_]\w*)\s*=(?!=)/g, function (m) { add(m[1], 'field', null, /self/.test(m[0]) ? 'self' : 'this'); });
    // parameters of functions found above count as local names
    out.slice().forEach(function (s) { (s.params || []).forEach(function (pr) { var n = /([A-Za-z_$][\w$]*)\s*(?::[^=]*)?(?:=.*)?$/.exec(pr.replace(/^[*&.\s]+/, '')); if (n && !/^(int|char|float|double|long|const|void|String|bool)$/.test(n[1])) add(n[1], 'variable'); }); });
    return out;
  }

  /* --------------------------------------------------------------- matching */
  function matchScore(name, pre) {
    if (!pre) return 1;
    if (name.indexOf(pre) === 0) return name.length === pre.length ? 0 : 100;
    var ln = name.toLowerCase(), lp = pre.toLowerCase();
    if (ln.indexOf(lp) === 0) return ln.length === lp.length ? 0 : 90;
    if (lp.length < 2 || ln.charAt(0) !== lp.charAt(0)) return -1;
    var j = 0, bonus = 0, gaps = 0;
    for (var i = 0; i < ln.length && j < lp.length; i++) {
      if (ln.charAt(i) === lp.charAt(j)) {
        var prev = name.charAt(i - 1), ch = name.charAt(i);
        if (i === 0 || /[_\-.:!?]/.test(prev) || (ch !== ln.charAt(i) && prev === ln.charAt(i - 1))) bonus += 4;
        j++;
      } else if (j) gaps++;
    }
    if (j < lp.length) return -1;
    return 40 + Math.min(20, bonus) - Math.min(25, gaps * 2);
  }
  var KIND_BONUS = { snippet: 7, local: 9, keyword: 5, function: 4, method: 6, property: 5, field: 6, class: 6, variable: 8, constant: 3, type: 3, project: 3, text: 0 };

  function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function snippetTrigger(sn) { return String(sn.name || '').toLowerCase().replace(/[^a-z0-9]+/g, ''); }
  function snippetsFor(lang) {
    if (!lang) return [];
    var own = (lang.snippets || []).slice(), names = {};
    own.forEach(function (s) { names[s.name] = 1; });
    (EXTRA[lang.id] || []).forEach(function (s) { if (!names[s.name]) own.push(s); });
    return own;
  }
  function stripSnippet(body) { return body.replace(/\$\{\d+:([^}]*)\}/g, '$1').replace(/\$\{([^}]*)\}/g, '$1').replace(/\$\d/g, ''); }
  function adaptCase(p, word, typed) {
    if (!p.ci || !typed) return word;
    if (typed === typed.toLowerCase() && /[a-z]/.test(typed)) return word.toLowerCase();
    if (typed === typed.toUpperCase()) return word.toUpperCase();
    return word;
  }

  /* --------------------------------------------------------------- complete */
  // o: { lang, before (line text before cursor), doc, files: [text], snippets, usage, explicit, symbolsCache }
  function complete(o) {
    var p = prep(o.lang), before = o.before || '', usage = o.usage || {};
    var docSyms = o.docSymbols || symbols(o.doc || '', o.lang);
    var fileSyms = o.fileSymbols || [].concat.apply([], (o.files || []).map(function (t) { return symbols(t, o.lang); }));
    var cand = [], seen = {};
    function push(label, kind, extra, bonus) {
      var key = kind === 'snippet' ? 'snip:' + label : label;
      if (seen[key]) return;
      seen[key] = 1;
      var it = { label: label, text: (extra && extra.text) || label, kind: kind, detail: (extra && extra.detail) || '', call: !!(extra && extra.call), params: (extra && extra.params) || null, snippet: extra && extra.snippet, match: (extra && extra.match) || label, bonus: bonus || 0 };
      cand.push(it);
    }
    function entryItem(e, kind, bonus) { push(e.name, kind || e.kind, { call: e.call && p.parens, params: e.params, detail: e.sig }, bonus); }

    // 1. member access: obj.  obj::  obj->  (and obj: for Lua, Erlang)
    var mre = new RegExp('((?:[A-Za-z_$@][\\w$]*)(?:\\s*(?:' + p.ops + ')\\s*[A-Za-z_$][\\w$]*)*|[)\\]"\'`])\\s*(' + p.ops + ')\\s*([A-Za-z_$][\\w$!?]*)?$');
    var mm = (p.id === 'markdown' || p.id === 'text') ? null : mre.exec(before);
    if (mm && !/^\d/.test(mm[1])) {
      var pre = mm[3] || '', objRaw = mm[1];
      var path = objRaw.replace(new RegExp('\\s*(?:' + p.ops + ')\\s*', 'g'), '.'), last = path.split('.').pop();
      var known = p.mem[path] || p.mem[last] || null;
      if (known) known.list.forEach(function (e) { entryItem(e, null, 10); });
      // names used after the same object anywhere in the project (obj.field, self.x, table.column)
      if (/^[A-Za-z_$@]/.test(last)) {
        var dre = new RegExp('(?:^|[^\\w$.])' + escRe(last) + '\\s*(?:' + p.ops + ')\\s*([A-Za-z_$][\\w$]*)(\\s*\\()?', 'g');
        [o.doc || ''].concat(o.files || []).forEach(function (t) {
          var m, n = 0; dre.lastIndex = 0;
          while ((m = dre.exec(t)) && n++ < 2000) { if (m[1] !== pre) push(m[1], m[2] ? 'method' : 'field', { call: !!m[2] && p.parens, params: m[2] ? [] : null }, 8); }
        });
        docSyms.concat(fileSyms).forEach(function (s) { if (s.owner && s.owner.toLowerCase() === last.toLowerCase()) push(s.name, 'field', null, 9); });
      }
      if (!known && (pre || o.explicit || cand.length)) p.any.list.forEach(function (e) { entryItem(e, null, 0); });
      if (!cand.length || (!pre && !o.explicit && !known && cand.length === p.any.list.length)) return null;
      return finish(pre, before.length - pre.length, true);
    }

    // 2. plain word
    var wm = p.wordRe.exec(before), prefix = wm ? wm[0] : '';
    if (prefix && /\d/.test(prefix.charAt(0))) prefix = '';
    if (!o.explicit && prefix.length < 2) return null;
    if (!o.noSnippets) (o.snippets || []).forEach(function (sn) { push(sn.name, 'snippet', { text: sn.name, snippet: sn.body, detail: stripSnippet(sn.body).split('\n')[0].slice(0, 60), match: snippetTrigger(sn) }, 0); });
    docSyms.forEach(function (s) { push(s.name, s.kind === 'function' ? 'function' : s.kind === 'class' ? 'class' : s.kind === 'constant' ? 'constant' : 'variable', { call: s.kind === 'function' && p.parens, params: s.params, detail: s.kind === 'function' && s.params ? s.name + '(' + s.params.join(', ') + ')' : 'in this file' }, 9); });
    p.kw.forEach(function (k) { push(adaptCase(p, k, prefix), 'keyword', null, 0); });
    p.fn.list.forEach(function (e) { push(adaptCase(p, e.name, prefix), 'function', { call: e.call && p.parens, params: e.params, detail: e.sig }, 0); });
    p.cst.forEach(function (k) { push(k, /^[A-Z][a-z]/.test(k) ? 'type' : 'constant', null, 0); });
    fileSyms.forEach(function (s) { push(s.name, s.kind === 'function' ? 'function' : s.kind === 'class' ? 'class' : 'variable', { call: s.kind === 'function' && p.parens, params: s.params, detail: 'from another file' }, 3); });
    var wre = new RegExp(p.wordSrc, 'g'), m2, n2 = 0, doc = o.doc || '';
    while ((m2 = wre.exec(doc)) && n2++ < 20000) { if (m2[0].length > 2 && m2[0] !== prefix) push(m2[0], 'text', { detail: '' }, 0); }
    return finish(prefix, before.length - prefix.length, false);

    function finish(pre, from, member) {
      var list = [];
      cand.forEach(function (it) {
        var sc = matchScore(it.match, pre);
        if (it.kind === 'snippet') { if (!pre || sc < 90) return; }
        else if (sc <= 0 && pre) return;
        if (!pre && it.kind === 'text') return;
        var u = usage[(member ? '.' : '') + it.label] || 0;
        it.score = pre ? sc + (KIND_BONUS[it.kind] || 0) + it.bonus + Math.min(12, u * 3) - it.label.length * 0.05 : it.bonus + Math.min(12, u * 3);
        list.push(it);
      });
      if (!list.length) return null;
      list.sort(function (a, b) { return b.score - a.score || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0); });
      return { from: from, to: before.length, prefix: pre, member: member, list: list.slice(0, o.limit || 50) };
    }
  }

  /* ---------------------------------------------------------- signature help */
  // o: { lang, before (text before the cursor, may span lines), doc, files, comment }
  function signature(o) {
    var p = prep(o.lang); if (!p.parens) return null;
    var s = (o.before || '').slice(-4000), lc = o.comment || '', stack = [], q = null;
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (q) { if (c === '\\') { i++; continue; } if (c === q || (c === '\n' && q !== '`')) q = null; continue; }
      if (lc && c === lc.charAt(0) && s.substr(i, lc.length) === lc) { var nl = s.indexOf('\n', i); if (nl < 0) return null; i = nl; continue; }
      if (c === '"' || c === '`' || (c === "'" && p.id !== 'rust')) { q = c; continue; }
      if (c === '(' || c === '[' || c === '{') stack.push({ c: c, i: i, commas: 0 });
      else if (c === ')' || c === ']' || c === '}') stack.pop();
      else if (c === ',' && stack.length) stack[stack.length - 1].commas++;
      else if (c === ';' && stack.length && stack[stack.length - 1].c === '(' && !/^(c|cpp|java|csharp|javascript|typescript|d|dart)$/.test(p.id)) { /* keep */ }
    }
    var top = stack[stack.length - 1];
    if (!top || top.c !== '(') return null;
    var head = s.slice(Math.max(0, top.i - 200), top.i);
    var hm = new RegExp('((?:[A-Za-z_$@][\\w$]*\\s*(?:' + p.ops + ')\\s*)*)([A-Za-z_$@][\\w$!]*)\\s*$').exec(head);
    if (!hm || isKeyword(p, hm[2])) return null;
    var name = hm[2], objPath = hm[1].replace(new RegExp('\\s*(?:' + p.ops + ')\\s*$'), '').replace(new RegExp('\\s*(?:' + p.ops + ')\\s*', 'g'), '.');
    var e = null, sym = null;
    if (objPath) {
      var mem = p.mem[objPath] || p.mem[objPath.split('.').pop()];
      e = mem && mem.map[name];
      if (!e) e = p.any.map[name];
    } else e = p.fn.map[name] || p.fn.map[name.toUpperCase()];
    if (!e) {
      var all = (o.docSymbols || symbols(o.doc || '', o.lang)).concat(o.fileSymbols || [].concat.apply([], (o.files || []).map(function (t) { return symbols(t, o.lang); })));
      for (var k = 0; k < all.length; k++) if (all[k].name === name && all[k].kind === 'function' && all[k].params) { sym = all[k]; break; }
      if (sym) e = { name: name, params: sym.params };
    }
    if (!e || !e.params) return null;
    var label = (objPath ? objPath + '.' : '') + name;
    var active = e.params.length ? Math.min(top.commas, e.params.length - 1) : -1;
    if (e.params.length && /^\*|^\.\.\.|\.\.\.$/.test(e.params[e.params.length - 1]) && top.commas >= e.params.length) active = e.params.length - 1;
    return { name: label, params: e.params, active: active };
  }

  /* ----------------------------------------------------------- snippet stops */
  // ${1:text} / $1 numbered stops, ${text} unnumbered stops (in order, after numbered), $0 final cursor.
  function parseSnippet(body, indent, unit) {
    indent = indent || ''; unit = unit || '    ';
    var src = body.replace(/\t/g, unit).split('\n').join('\n' + indent);
    var text = '', stops = {}, order = [], auto = 1000, end = null, i = 0;
    while (i < src.length) {
      var ch = src.charAt(i);
      if (ch === '\\' && src.charAt(i + 1) === '$') { text += '$'; i += 2; continue; }
      if (ch === '$') {
        var rest = src.slice(i), m = /^\$\{(\d+):([^}]*)\}/.exec(rest) || /^\$(\d+)/.exec(rest), n = null, ph = '';
        if (m) { n = +m[1]; ph = m[2] || ''; }
        else if ((m = /^\$\{([^}]*)\}/.exec(rest))) { ph = m[1]; n = null; for (var k in stops) if (stops[k].ph === ph && k >= 1000) n = +k; if (n == null) n = auto++; }
        if (m) {
          if (n === 0) end = text.length;
          else if (!stops[n]) { stops[n] = { from: text.length, to: text.length + ph.length, ph: ph, n: n, mirrors: [] }; order.push(n); }
          else stops[n].mirrors.push({ from: text.length, to: text.length + ph.length });
          text += ph; i += m[0].length; continue;
        }
      }
      text += ch; i++;
    }
    order.sort(function (a, b) { return a - b; });
    return { text: text, stops: order.map(function (n) { var s = stops[n]; return { from: s.from, to: s.to, mirrors: s.mirrors }; }), end: end == null ? text.length : end };
  }
  // Snippet whose trigger the word before the cursor completes exactly (or uniquely, 3+ letters).
  function snippetForWord(list, word) {
    if (!word) return null;
    var w = word.toLowerCase(), exact = null, pre = [];
    (list || []).forEach(function (sn) { var t = snippetTrigger(sn); if (t === w) exact = exact || sn; else if (t.indexOf(w) === 0) pre.push(sn); });
    if (exact) return exact;
    return (w.length >= 3 && pre.length === 1) ? pre[0] : null;
  }

  var API = {
    DICT: D, EXTRA: EXTRA, prep: prep, complete: complete, signature: signature, symbols: symbols,
    parseSnippet: parseSnippet, snippetsFor: snippetsFor, snippetTrigger: snippetTrigger, snippetForWord: snippetForWord,
    matchScore: matchScore, languages: function () { return Object.keys(D); },
  };
  root.Autofill = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof self !== 'undefined' ? self : this);
