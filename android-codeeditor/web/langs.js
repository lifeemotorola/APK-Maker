/* Code Studio - language registry: file types, editor modes, runners, templates, snippets.
 * runner: offline engine id (handled by worker.js or the page), or null for online-only.
 * online: candidate language names in the Wandbox compiler list (matched case-insensitively).
 */
(function (root) {
  'use strict';
  var L = [];
  function def(o) { o.snippets = o.snippets || []; o.online = o.online || []; L.push(o); return o; }

  def({ id: 'javascript', name: 'JavaScript', exts: ['js', 'mjs', 'cjs'], mode: 'javascript', runner: 'js', online: ['JavaScript'], color: '#f7df1e', comment: '//',
    template: '// JavaScript runs offline. input() / prompt() read from the console.\nconst name = input("What is your name? ");\nconsole.log(`Hello, ${name}!`);\n\nconst squares = [1, 2, 3, 4, 5].map(n => n * n);\nconsole.log("Squares:", squares);\n',
    snippets: [
      { name: 'function', body: 'function ${name}(${args}) {\n  $0\n}\n' },
      { name: 'arrow fn', body: 'const ${name} = (${args}) => {\n  $0\n};\n' },
      { name: 'for loop', body: 'for (let i = 0; i < ${n}; i++) {\n  $0\n}\n' },
      { name: 'for...of', body: 'for (const ${item} of ${items}) {\n  $0\n}\n' },
      { name: 'if / else', body: 'if (${cond}) {\n  $0\n} else {\n  \n}\n' },
      { name: 'class', body: 'class ${Name} {\n  constructor(${args}) {\n    $0\n  }\n}\n' },
      { name: 'try / catch', body: 'try {\n  $0\n} catch (err) {\n  console.error(err);\n}\n' },
      { name: 'async fn', body: 'async function ${name}() {\n  $0\n}\n' },
      { name: 'console.log', body: 'console.log($0);' },
      { name: 'read number', body: 'const ${n} = Number(input("${Enter a number}: "));\n$0' },
    ] });
  def({ id: 'typescript', name: 'TypeScript', exts: ['ts', 'mts'], mode: 'text/typescript', runner: 'ts', online: ['TypeScript'], color: '#3178c6', comment: '//',
    template: '// TypeScript is compiled offline, then run.\ninterface Person { name: string; age: number }\n\nfunction greet(p: Person): string {\n  return `Hello ${p.name}, you are ${p.age}`;\n}\n\nconst age: number = Number(input("Age? "));\nconsole.log(greet({ name: "Ada", age }));\n',
    snippets: [
      { name: 'interface', body: 'interface ${Name} {\n  $0\n}\n' },
      { name: 'type', body: 'type ${Name} = $0;\n' },
      { name: 'function', body: 'function ${name}(${arg}: ${type}): ${ret} {\n  $0\n}\n' },
      { name: 'class', body: 'class ${Name} {\n  constructor(private ${field}: ${type}) {}\n  $0\n}\n' },
      { name: 'enum', body: 'enum ${Name} {\n  $0\n}\n' },
      { name: 'generic fn', body: 'function ${name}<T>(value: T): T {\n  $0\n  return value;\n}\n' },
    ] });
  def({ id: 'python', name: 'Python 3', exts: ['py', 'pyw'], mode: 'python', runner: 'python', online: ['Python'], color: '#3776ab', comment: '#',
    template: '# Python 3 runs offline (Pyodide). input() reads from the console.\nname = input("What is your name? ")\nprint(f"Hello, {name}!")\n\nnums = [int(x) for x in input("Enter numbers separated by spaces: ").split()]\nprint("Sum:", sum(nums), "Max:", max(nums) if nums else None)\n',
    snippets: [
      { name: 'def', body: 'def ${name}(${args}):\n    $0\n' },
      { name: 'class', body: 'class ${Name}:\n    def __init__(self${args}):\n        $0\n' },
      { name: 'for range', body: 'for i in range(${n}):\n    $0\n' },
      { name: 'for in', body: 'for ${item} in ${items}:\n    $0\n' },
      { name: 'while', body: 'while ${cond}:\n    $0\n' },
      { name: 'if / elif', body: 'if ${cond}:\n    $0\nelif :\n    pass\nelse:\n    pass\n' },
      { name: 'try / except', body: 'try:\n    $0\nexcept Exception as e:\n    print("Error:", e)\n' },
      { name: 'main guard', body: 'def main():\n    $0\n\n\nif __name__ == "__main__":\n    main()\n' },
      { name: 'list comp', body: '[${x} for ${x} in ${items}$0]' },
      { name: 'with open', body: 'with open("${file}") as f:\n    $0\n' },
      { name: 'read int', body: '${n} = int(input("${Enter a number}: "))\n$0' },
    ] });
  def({ id: 'html', name: 'HTML', exts: ['html', 'htm'], mode: 'htmlmixed', runner: 'html', color: '#e34f26', comment: '<!--',
    template: '<!DOCTYPE html>\n<html>\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>My Page</title>\n  <link rel="stylesheet" href="style.css">\n</head>\n<body>\n  <h1>Hello, web!</h1>\n  <button id="btn">Click me</button>\n  <p id="out"></p>\n  <script src="script.js"></script>\n</body>\n</html>\n',
    snippets: [
      { name: 'html5 page', body: '<!DOCTYPE html>\n<html>\n<head>\n  <meta charset="utf-8">\n  <title>${Title}</title>\n</head>\n<body>\n  $0\n</body>\n</html>\n' },
      { name: 'div.class', body: '<div class="${name}">\n  $0\n</div>' },
      { name: 'link css', body: '<link rel="stylesheet" href="${style.css}">' },
      { name: 'script', body: '<script>\n  $0\n</script>' },
      { name: 'form', body: '<form>\n  <label>${Name} <input name="${name}"></label>\n  <button type="submit">Send</button>\n</form>' },
      { name: 'ul list', body: '<ul>\n  <li>$0</li>\n</ul>' },
      { name: 'table', body: '<table>\n  <tr><th>${A}</th><th>B</th></tr>\n  <tr><td>$0</td><td></td></tr>\n</table>' },
      { name: 'canvas', body: '<canvas id="${c}" width="300" height="200"></canvas>' },
    ] });
  def({ id: 'css', name: 'CSS', exts: ['css'], mode: 'css', runner: 'html', color: '#1572b6', comment: '/*',
    template: 'body {\n  font-family: system-ui, sans-serif;\n  margin: 24px;\n  background: #f4f6fb;\n  color: #1d2433;\n}\n\nbutton {\n  padding: 10px 18px;\n  border: 0;\n  border-radius: 8px;\n  background: #3b82f6;\n  color: white;\n}\n',
    snippets: [
      { name: 'rule', body: '${selector} {\n  $0\n}\n' },
      { name: 'flex center', body: 'display: flex;\nalign-items: center;\njustify-content: center;\n' },
      { name: 'grid', body: 'display: grid;\ngrid-template-columns: repeat(${3}, 1fr);\ngap: ${12px};\n' },
      { name: 'media query', body: '@media (max-width: ${600px}) {\n  $0\n}\n' },
      { name: 'keyframes', body: '@keyframes ${name} {\n  from { $0 }\n  to { }\n}\n' },
    ] });
  def({ id: 'markdown', name: 'Markdown', exts: ['md', 'markdown'], mode: 'gfm', runner: 'md', color: '#7c8a9e', comment: '<!--',
    template: '# My Notes\n\nSome **bold**, some *italic*, and `inline code`.\n\n- item one\n- item two\n\n```python\nprint("code block")\n```\n\n| Name | Score |\n|------|-------|\n| Ada  | 98    |\n',
    snippets: [
      { name: 'heading', body: '## $0' }, { name: 'link', body: '[${text}](${url})' }, { name: 'image', body: '![${alt}](${src})' },
      { name: 'code block', body: '```${lang}\n$0\n```\n' }, { name: 'table', body: '| ${A} | B |\n|---|---|\n| $0 |  |\n' }, { name: 'task list', body: '- [ ] $0\n- [x] done\n' },
    ] });
  def({ id: 'json', name: 'JSON', exts: ['json'], mode: 'application/json', runner: 'json', color: '#8bc34a', comment: '',
    template: '{\n  "name": "code-studio",\n  "version": 1,\n  "tags": ["editor", "offline"],\n  "nested": { "ok": true }\n}\n',
    snippets: [{ name: 'object', body: '{\n  "${key}": $0\n}' }, { name: 'array', body: '[\n  $0\n]' }] });
  def({ id: 'yaml', name: 'YAML', exts: ['yaml', 'yml'], mode: 'yaml', runner: 'yaml', color: '#cb171e', comment: '#',
    template: 'name: code-studio\nversion: 1\ntags:\n  - editor\n  - offline\nsettings:\n  theme: dark\n  fontSize: 14\n',
    snippets: [{ name: 'mapping', body: '${key}:\n  $0' }, { name: 'list', body: '- $0' }] });
  def({ id: 'sql', name: 'SQL (SQLite)', exts: ['sql'], mode: 'text/x-sqlite', runner: 'sql', online: ['SQL'], color: '#4479a1', comment: '--',
    template: '-- SQLite runs offline. Each statement result is printed as a table.\nCREATE TABLE students (id INTEGER PRIMARY KEY, name TEXT, score INTEGER);\nINSERT INTO students (name, score) VALUES (\'Ada\', 98), (\'Linus\', 87), (\'Grace\', 93);\n\nSELECT name, score FROM students ORDER BY score DESC;\nSELECT AVG(score) AS average, COUNT(*) AS total FROM students;\n',
    snippets: [
      { name: 'create table', body: 'CREATE TABLE ${name} (\n  id INTEGER PRIMARY KEY,\n  $0\n);\n' },
      { name: 'select', body: 'SELECT ${cols} FROM ${table} WHERE $0;' },
      { name: 'insert', body: 'INSERT INTO ${table} (${cols}) VALUES ($0);' },
      { name: 'update', body: 'UPDATE ${table} SET ${col} = ${val} WHERE $0;' },
      { name: 'join', body: 'SELECT * FROM ${a}\nJOIN ${b} ON ${a}.id = ${b}.${a}_id\nWHERE $0;' },
      { name: 'group by', body: 'SELECT ${col}, COUNT(*) FROM ${table} GROUP BY ${col}$0;' },
    ] });
  def({ id: 'lua', name: 'Lua', exts: ['lua'], mode: 'lua', runner: 'lua', online: ['Lua'], color: '#000080', comment: '--',
    template: '-- Lua 5.3 runs offline (Fengari). io.read() reads from the console.\nio.write("What is your name? ")\nlocal name = io.read()\nprint("Hello, " .. name .. "!")\n\nlocal t = {}\nfor i = 1, 5 do t[#t + 1] = i * i end\nprint(table.concat(t, ", "))\n',
    snippets: [
      { name: 'function', body: 'local function ${name}(${args})\n  $0\nend\n' },
      { name: 'for', body: 'for i = 1, ${n} do\n  $0\nend\n' },
      { name: 'pairs', body: 'for k, v in pairs(${t}) do\n  $0\nend\n' },
      { name: 'if', body: 'if ${cond} then\n  $0\nelse\nend\n' },
      { name: 'while', body: 'while ${cond} do\n  $0\nend\n' },
    ] });
  def({ id: 'c', name: 'C', exts: ['c', 'h'], mode: 'text/x-csrc', runner: 'c', online: ['C'], color: '#5c6bc0', comment: '//',
    template: '#include <stdio.h>\n\n/* Runs offline with the built-in MiniC interpreter,\n   or online with real gcc (Run menu). */\nint main(void) {\n    char name[64];\n    int n;\n    printf("Your name: ");\n    scanf("%63s", name);\n    printf("How many squares? ");\n    scanf("%d", &n);\n    printf("Hello, %s!\\n", name);\n    for (int i = 1; i <= n; i++)\n        printf("%d squared is %d\\n", i, i * i);\n    return 0;\n}\n',
    snippets: [
      { name: 'main', body: '#include <stdio.h>\n\nint main(void) {\n    $0\n    return 0;\n}\n' },
      { name: 'for', body: 'for (int i = 0; i < ${n}; i++) {\n    $0\n}\n' },
      { name: 'while', body: 'while (${cond}) {\n    $0\n}\n' },
      { name: 'printf', body: 'printf("${%d}\\n", $0);' },
      { name: 'scanf int', body: 'int ${x};\nscanf("%d", &${x});\n$0' },
      { name: 'struct', body: 'typedef struct {\n    $0\n} ${Name};\n' },
      { name: 'function', body: '${int} ${name}(${args}) {\n    $0\n}\n' },
      { name: 'switch', body: 'switch (${x}) {\ncase ${1}:\n    $0\n    break;\ndefault:\n    break;\n}\n' },
      { name: 'malloc', body: '${int} *${p} = malloc(${n} * sizeof(${int}));\nif (!${p}) return 1;\n$0\nfree(${p});\n' },
    ] });
  def({ id: 'cpp', name: 'C++', exts: ['cpp', 'cc', 'cxx', 'hpp', 'hh'], mode: 'text/x-c++src', runner: null, online: ['C++'], color: '#00599c', comment: '//',
    template: '#include <iostream>\n#include <string>\n#include <vector>\nusing namespace std;\n\nint main() {\n    string name;\n    cout << "Your name: ";\n    cin >> name;\n    vector<int> v = {5, 3, 8, 1};\n    int sum = 0;\n    for (int x : v) sum += x;\n    cout << "Hello, " << name << "! Sum = " << sum << endl;\n    return 0;\n}\n',
    snippets: [
      { name: 'main', body: '#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n    $0\n    return 0;\n}\n' },
      { name: 'class', body: 'class ${Name} {\npublic:\n    ${Name}() {}\n    $0\nprivate:\n};\n' },
      { name: 'for range', body: 'for (auto& ${x} : ${v}) {\n    $0\n}\n' },
      { name: 'vector', body: 'vector<${int}> ${v}($0);' },
      { name: 'cout', body: 'cout << $0 << endl;' },
    ] });
  def({ id: 'java', name: 'Java', exts: ['java'], mode: 'text/x-java', runner: null, online: ['Java'], color: '#b07219', comment: '//',
    template: 'import java.util.*;\n\n// Runs online. Keep the class name Main (no "public").\nclass Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        System.out.print("Your name: ");\n        String name = sc.hasNext() ? sc.next() : "friend";\n        System.out.println("Hello, " + name + "!");\n        int[] a = {4, 2, 9, 1};\n        Arrays.sort(a);\n        System.out.println(Arrays.toString(a));\n    }\n}\n',
    snippets: [
      { name: 'main class', body: 'import java.util.*;\n\nclass Main {\n    public static void main(String[] args) {\n        $0\n    }\n}\n' },
      { name: 'method', body: 'static ${int} ${name}(${args}) {\n    $0\n}\n' },
      { name: 'for', body: 'for (int i = 0; i < ${n}; i++) {\n    $0\n}\n' },
      { name: 'println', body: 'System.out.println($0);' },
      { name: 'Scanner', body: 'Scanner sc = new Scanner(System.in);\nint ${n} = sc.nextInt();\n$0' },
      { name: 'ArrayList', body: 'List<${Integer}> ${list} = new ArrayList<>();\n$0' },
    ] });
  def({ id: 'csharp', name: 'C#', exts: ['cs'], mode: 'text/x-csharp', runner: null, online: ['C#'], color: '#178600', comment: '//',
    template: 'using System;\n\nclass Program {\n    static void Main() {\n        Console.Write("Your name: ");\n        var name = Console.ReadLine() ?? "friend";\n        Console.WriteLine($"Hello, {name}!");\n    }\n}\n',
    snippets: [{ name: 'Main', body: 'using System;\n\nclass Program {\n    static void Main() {\n        $0\n    }\n}\n' }, { name: 'WriteLine', body: 'Console.WriteLine($0);' }, { name: 'foreach', body: 'foreach (var ${x} in ${items}) {\n    $0\n}\n' }] });
  def({ id: 'go', name: 'Go', exts: ['go'], mode: 'go', runner: null, online: ['Go'], color: '#00add8', comment: '//',
    template: 'package main\n\nimport "fmt"\n\nfunc main() {\n\tvar name string\n\tfmt.Print("Your name: ")\n\tfmt.Scanln(&name)\n\tfmt.Printf("Hello, %s!\\n", name)\n}\n',
    snippets: [{ name: 'main', body: 'package main\n\nimport "fmt"\n\nfunc main() {\n\t$0\n}\n' }, { name: 'func', body: 'func ${name}(${args}) ${ret} {\n\t$0\n}\n' }, { name: 'for range', body: 'for i, v := range ${items} {\n\t$0\n}\n' }, { name: 'if err', body: 'if err != nil {\n\t$0\n}\n' }] });
  def({ id: 'rust', name: 'Rust', exts: ['rs'], mode: 'rust', runner: null, online: ['Rust'], color: '#dea584', comment: '//',
    template: 'use std::io;\n\nfn main() {\n    let mut name = String::new();\n    println!("Your name:");\n    io::stdin().read_line(&mut name).unwrap();\n    println!("Hello, {}!", name.trim());\n    let v: Vec<i32> = (1..=5).map(|x| x * x).collect();\n    println!("{:?}", v);\n}\n',
    snippets: [{ name: 'fn main', body: 'fn main() {\n    $0\n}\n' }, { name: 'fn', body: 'fn ${name}(${args}) -> ${ret} {\n    $0\n}\n' }, { name: 'struct', body: '#[derive(Debug)]\nstruct ${Name} {\n    $0\n}\n' }, { name: 'match', body: 'match ${x} {\n    $0 => {},\n    _ => {},\n}\n' }] });
  def({ id: 'kotlin', name: 'Kotlin', exts: ['kt', 'kts'], mode: 'text/x-kotlin', runner: null, online: ['Kotlin'], ce: 'kotlin', color: '#a97bff', comment: '//',
    template: 'fun main() {\n    print("Your name: ")\n    val name = readLine() ?: "friend"\n    println("Hello, $name!")\n    val squares = (1..5).map { it * it }\n    println(squares)\n}\n',
    snippets: [{ name: 'main', body: 'fun main() {\n    $0\n}\n' }, { name: 'fun', body: 'fun ${name}(${args}): ${Unit} {\n    $0\n}\n' }, { name: 'data class', body: 'data class ${Name}(val ${x}: ${Int})\n' }] });
  def({ id: 'swift', name: 'Swift', exts: ['swift'], mode: 'swift', runner: null, online: ['Swift'], color: '#f05138', comment: '//',
    template: 'print("Your name: ", terminator: "")\nlet name = readLine() ?? "friend"\nprint("Hello, \\(name)!")\n', snippets: [{ name: 'func', body: 'func ${name}(${args}) -> ${Void} {\n    $0\n}\n' }] });
  def({ id: 'ruby', name: 'Ruby', exts: ['rb'], mode: 'ruby', runner: null, online: ['Ruby'], color: '#cc342d', comment: '#',
    template: 'print "Your name: "\nname = (gets || "friend").chomp\nputs "Hello, #{name}!"\nputs (1..5).map { |x| x * x }.inspect\n', snippets: [{ name: 'def', body: 'def ${name}(${args})\n  $0\nend\n' }, { name: 'each', body: '${items}.each do |${x}|\n  $0\nend\n' }] });
  def({ id: 'php', name: 'PHP', exts: ['php'], mode: 'application/x-httpd-php', runner: null, online: ['PHP'], color: '#777bb4', comment: '//',
    template: '<?php\necho "Your name: ";\n$name = trim(fgets(STDIN) ?: "friend");\necho "Hello, $name!\\n";\nprint_r(array_map(fn($x) => $x * $x, [1, 2, 3]));\n', snippets: [{ name: 'function', body: 'function ${name}(${args}) {\n    $0\n}\n' }] });
  def({ id: 'perl', name: 'Perl', exts: ['pl', 'pm'], mode: 'perl', runner: null, online: ['Perl'], color: '#39457e', comment: '#',
    template: 'use strict;\nuse warnings;\nprint "Your name: ";\nmy $name = <STDIN> // "friend";\nchomp $name;\nprint "Hello, $name!\\n";\n', snippets: [] });
  def({ id: 'haskell', name: 'Haskell', exts: ['hs'], mode: 'haskell', runner: null, online: ['Haskell'], color: '#5e5086', comment: '--',
    template: 'main :: IO ()\nmain = do\n  putStrLn "Your name:"\n  name <- getLine\n  putStrLn ("Hello, " ++ name ++ "!")\n  print (map (^2) [1..5])\n', snippets: [] });
  def({ id: 'scala', name: 'Scala', exts: ['scala'], mode: 'text/x-scala', runner: null, online: ['Scala'], color: '#c22d40', comment: '//',
    template: 'object Main extends App {\n  println("Hello from Scala!")\n  println((1 to 5).map(x => x * x).mkString(", "))\n}\n', snippets: [] });
  def({ id: 'dart', name: 'Dart', exts: ['dart'], mode: 'dart', runner: null, online: ['Dart'], ce: 'dart', color: '#00b4ab', comment: '//', template: 'void main() {\n  print("Hello from Dart!");\n}\n' });
  def({ id: 'r', name: 'R', exts: ['r', 'R'], mode: 'r', runner: null, online: ['R'], color: '#276dc3', comment: '#', template: 'x <- c(4, 8, 15, 16, 23, 42)\ncat("Mean:", mean(x), "\\n")\nprint(summary(x))\n' });
  def({ id: 'julia', name: 'Julia', exts: ['jl'], mode: 'julia', runner: null, online: ['Julia'], color: '#9558b2', comment: '#', template: 'println("Hello from Julia!")\nprintln([x^2 for x in 1:5])\n' });
  def({ id: 'pascal', name: 'Pascal', exts: ['pas', 'pp'], mode: 'pascal', runner: null, online: ['Pascal'], color: '#e3f171', comment: '//', template: 'program Hello;\nvar name: string;\nbegin\n  write(\'Your name: \');\n  readln(name);\n  writeln(\'Hello, \', name, \'!\');\nend.\n' });
  def({ id: 'fortran', name: 'Fortran', exts: ['f90', 'f95', 'f'], mode: 'fortran', runner: null, online: ['Fortran'], ce: 'fortran', color: '#734f96', comment: '!', template: 'program hello\n  print *, "Hello from Fortran!"\nend program hello\n' });
  def({ id: 'erlang', name: 'Erlang', exts: ['erl'], mode: 'erlang', runner: null, online: ['Erlang'], color: '#a90533', comment: '%', template: '-module(prog).\n-export([main/0]).\n\nmain() ->\n    io:format("Hello from Erlang!~n").\n' });
  def({ id: 'elixir', name: 'Elixir', exts: ['ex', 'exs'], mode: 'ruby', runner: null, online: ['Elixir'], color: '#6e4a7e', comment: '#', template: 'IO.puts "Hello from Elixir!"\nIO.inspect Enum.map(1..5, &(&1 * &1))\n' });
  def({ id: 'd', name: 'D', exts: ['d'], mode: 'd', runner: null, online: ['D'], color: '#ba595e', comment: '//', template: 'import std.stdio;\n\nvoid main() {\n    writeln("Hello from D!");\n}\n' });
  def({ id: 'nim', name: 'Nim', exts: ['nim'], mode: 'python', runner: null, online: ['Nim'], color: '#ffc200', comment: '#', template: 'echo "Hello from Nim!"\nfor i in 1..5:\n  echo i * i\n' });
  def({ id: 'zig', name: 'Zig', exts: ['zig'], mode: 'rust', runner: null, online: ['Zig'], color: '#ec915c', comment: '//', template: 'const std = @import("std");\n\npub fn main() void {\n    std.debug.print("Hello from Zig!\\n", .{});\n}\n' });
  def({ id: 'ocaml', name: 'OCaml', exts: ['ml', 'mli'], mode: 'text/x-ocaml', runner: null, online: ['OCaml'], color: '#ee6a1a', comment: '(*', template: 'let () =\n  print_endline "Hello from OCaml!";\n  List.iter (fun x -> Printf.printf "%d " (x * x)) [1; 2; 3; 4; 5];\n  print_newline ()\n' });
  def({ id: 'fsharp', name: 'F#', exts: ['fs', 'fsx'], mode: 'text/x-fsharp', runner: null, online: ['F#'], ce: 'fsharp', color: '#b845fc', comment: '//', template: 'printfn "Hello from F#!"\n[1..5] |> List.map (fun x -> x * x) |> printfn "%A"\n' });
  def({ id: 'groovy', name: 'Groovy', exts: ['groovy'], mode: 'groovy', runner: null, online: ['Groovy'], color: '#4298b8', comment: '//', template: 'println "Hello from Groovy!"\nprintln((1..5).collect { it * it })\n' });
  def({ id: 'crystal', name: 'Crystal', exts: ['cr'], mode: 'crystal', runner: null, online: ['Crystal'], color: '#000100', comment: '#', template: 'puts "Hello from Crystal!"\n' });
  def({ id: 'lisp', name: 'Common Lisp', exts: ['lisp', 'cl', 'lsp'], mode: 'commonlisp', runner: null, online: ['Lisp', 'Common Lisp'], color: '#3fb68b', comment: ';', template: '(format t "Hello from Common Lisp!~%")\n(print (mapcar (lambda (x) (* x x)) \'(1 2 3 4 5)))\n' });
  def({ id: 'scheme', name: 'Scheme', exts: ['scm', 'ss', 'rkt'], mode: 'scheme', runner: 'scheme', online: [], color: '#1e4aec', comment: ';',
    template: '; MiniScheme runs offline (tail calls, records, call/cc, hash tables).\n(define (fact n) (if (= n 0) 1 (* n (fact (- n 1)))))\n(display "Your name: ")\n(define name (read-line))\n(display (string-append "Hello, " name "!"))\n(newline)\n(for-each (lambda (i) (display (fact i)) (display " ")) \'(1 2 3 4 5 10))\n(newline)\n',
    snippets: [{ name: 'define fn', body: '(define (${name} ${args})\n  $0)\n' }, { name: 'let', body: '(let ((${x} ${val}))\n  $0)\n' }, { name: 'cond', body: '(cond\n  ((${test}) $0)\n  (else #f))\n' }, { name: 'named let', body: '(let loop ((i 0))\n  (when (< i ${n})\n    $0\n    (loop (+ i 1))))\n' }] });
  def({ id: 'basic', name: 'BASIC', exts: ['bas'], mode: 'vb', runner: 'basic', online: [], color: '#b3a000', comment: "'",
    template: "' TinyBASIC+ runs offline. Line numbers are optional.\nINPUT \"Your name\"; N$\nPRINT \"Hello, \"; N$; \"!\"\nFOR I = 1 TO 5\n  PRINT I; \" squared is\"; I * I\nNEXT I\nIF LEN(N$) > 3 THEN\n  PRINT \"That is a long name.\"\nELSE\n  PRINT \"Short and sweet.\"\nEND IF\nEND\n",
    snippets: [{ name: 'FOR', body: 'FOR ${I} = 1 TO ${10}\n  $0\nNEXT ${I}\n' }, { name: 'IF block', body: 'IF ${cond} THEN\n  $0\nELSE\nEND IF\n' }, { name: 'WHILE', body: 'WHILE ${cond}\n  $0\nWEND\n' }, { name: 'INPUT', body: 'INPUT "${prompt}"; ${X}\n$0' }, { name: 'SUB (GOSUB)', body: 'GOSUB ${Label}\nEND\n${Label}:\n  $0\nRETURN\n' }] });
  def({ id: 'brainfuck', name: 'Brainfuck', exts: ['bf', 'b'], mode: 'brainfuck', runner: 'bf', online: [], color: '#6c6c6c', comment: '',
    template: 'Hello World program (comments are any other characters)\n++++++++[>++++[>++>+++>+++>+<<<<-]>+>+>->>+[<]<-]>>.>---.+++++++..+++.>>.<-.<.+++.------.--------.>>+.>++.\nEcho one line of input back:\n,[.,]\n' });
  def({ id: 'shell', name: 'Shell', exts: ['sh', 'bash'], mode: 'shell', runner: 'sh', online: ['Bash script', 'bash'], color: '#4eaa25', comment: '#',
    template: '#!/bin/sh\n# MiniShell runs offline on a virtual filesystem with your project files.\necho "Files in this project:"\nls -l\nread -p "Your name? " name\necho "Hello, $name!"\nfor i in 1 2 3; do\n  echo "count $i: $((i * i))"\ndone\nprintf "%s\\n" banana apple cherry | sort | head -2\n',
    snippets: [{ name: 'if', body: 'if [ ${cond} ]; then\n  $0\nfi\n' }, { name: 'for', body: 'for ${x} in ${items}; do\n  $0\ndone\n' }, { name: 'while read', body: 'while read -r line; do\n  $0\ndone < ${file}\n' }, { name: 'function', body: '${name}() {\n  $0\n}\n' }, { name: 'case', body: 'case "$${var}" in\n  ${pattern}) $0 ;;\n  *) ;;\nesac\n' }] });
  def({ id: 'text', name: 'Plain text', exts: ['txt', 'log', 'csv', 'tsv', 'ini', 'cfg', 'conf', 'env'], mode: 'text/plain', runner: null, online: [], color: '#9aa4b2', comment: '#', template: '' });
  def({ id: 'xml', name: 'XML', exts: ['xml', 'svg', 'xsl'], mode: 'xml', runner: 'html', online: [], color: '#0060ac', comment: '<!--', template: '<?xml version="1.0" encoding="UTF-8"?>\n<root>\n  <item id="1">Hello</item>\n</root>\n' });
  def({ id: 'toml', name: 'TOML', exts: ['toml'], mode: 'toml', runner: null, online: [], color: '#9c4221', comment: '#', template: '[package]\nname = "demo"\nversion = "0.1.0"\n' });
  def({ id: 'dockerfile', name: 'Dockerfile', exts: ['dockerfile'], mode: 'dockerfile', runner: null, online: [], color: '#384d54', comment: '#', template: 'FROM alpine:3.20\nRUN echo hello\n' });

  var byId = {}, byExt = {};
  L.forEach(function (l) { byId[l.id] = l; l.exts.forEach(function (e) { byExt[e.toLowerCase()] = l; }); });

  function forFile(name) {
    var base = String(name || '').split('/').pop();
    if (/^dockerfile$/i.test(base)) return byId.dockerfile;
    if (/^makefile$/i.test(base)) return byId.text;
    var m = /\.([^.]+)$/.exec(base);
    return (m && byExt[m[1].toLowerCase()]) || byId.text;
  }
  // default main file name for a new project in a language
  function mainFile(l) {
    var e = l.exts[0];
    if (l.id === 'java') return 'Main.java';
    if (l.id === 'html') return 'index.html';
    if (l.id === 'markdown') return 'README.md';
    return 'main.' + e;
  }
  root.Langs = { list: L, byId: byId, forFile: forFile, mainFile: mainFile };
})(typeof window !== 'undefined' ? window : globalThis);
