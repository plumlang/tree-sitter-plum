# tree-sitter-plum

[Tree-sitter](https://tree-sitter.github.io/) grammar for
[Plumlang](https://plum.elixpo.com), a small language with its own words:
`plant` for variables, `root` for constants, `branch` for functions, `tree`
for classes, `seed` for imports, `drop` to print, `good` / `bad` for booleans.

It gives editors syntax highlighting, code folding, indentation, symbol
outlines (tags) and scope-aware navigation for `.plum` files. The language
itself is documented at **<https://plum.elixpo.com/docs/>**.

```plum
seed math

tree Planet {
    name: str
    radius_km: float

    branch area() -> float => 4.0 * math.PI * self.radius_km ** 2
}

for p in [Planet("Earth", 6371.0)] {
    drop("{p.name}: {p.area():.0} km²")
}
```

## What it covers

The whole language as the reference implementation parses it: comments
(`#` lines, nested `#[ ... ]#` block comments and `##` doc comments, as
`comment`, `block_comment` and `doc_comment`),
integers in every base, floats, strings with escapes, `{interpolation}` and
`{value:format}` (with a nested `{width}` or `{precision}`, as in
`"{x:>{w}.{p}f}"`), `"""` multi-line strings, raw strings `r"..."` and
`r"""..."""` (`raw_string`), every operator at the reference
parser's precedence, declarations (`plant`, `root`, `branch`, `tree`,
`trait`, `kind`), inheritance and traits, fields with defaults and `weak`,
lambdas, `if` / `match` as statements and expressions (match arms on their
own lines or separated by commas), `if plant` and `while plant`
unwrapping, `for` / `while` (ranges with a `step`, as `99..=0 step -1`),
open-ended slices (`xs[1..]`, `xs[..2]`), `Channel[T]()` with any type `T`
(`Channel[int?]()`, as a `generic_type`), `foreign` blocks of C functions
(`foreign_declaration`; `foreign` stays a name everywhere else),
`try` / `catch` / `finally`, `try` expressions and `throw` used as a value
(`throw_expression`, as in `x ?? throw E()`), `seed` imports (modules, aliases, name lists, relative paths),
type annotations (optionals, generics, function types, module types),
tuples (`tuple_type` `(int, str)`, `tuple` values, items by number as in
`pair.0.1`, `tuple_pattern` in `plant (a, b) = ...` and `for (k, v) in`,
tuple patterns in `match`, and `parenthesized_type` for `((int) -> int)?`),
optional chaining (`?.`, `??`) and `spawn`.

A statement ends at the end of its line. A small external scanner
(`src/scanner.c`) emits a newline token only where a statement can end, so
lines continue inside `(`, `[` and after an operator, as in the reference
lexer, `else`, `catch` and `finally` may start the line after a `}`, and a
line that starts with `.name` or `?.name` continues a method chain.

Every valid `.plum` file in the Plumlang repository's `examples/` and
`tests/lang/` parses without an `ERROR` or `MISSING` node; CI checks this on
every push.

## Editor setup

The queries in `queries/` use the capture names shared by nvim-treesitter,
Zed and the `tree-sitter` CLI: `highlights.scm`, `locals.scm`, `tags.scm`,
`folds.scm`, `indents.scm` and `injections.scm`.

### Neovim

Until Plumlang is in nvim-treesitter, register the parser yourself.

With the nvim-treesitter `main` branch:

```lua
vim.filetype.add({ extension = { plum = 'plum' } })

vim.api.nvim_create_autocmd('User', {
  pattern = 'TSUpdate',
  callback = function()
    require('nvim-treesitter.parsers').plum = {
      install_info = {
        url = 'https://github.com/plumlang/tree-sitter-plum',
        branch = 'main',
        queries = 'queries', -- install the queries from this repository
      },
    }
  end,
})

vim.api.nvim_create_autocmd('FileType', {
  pattern = 'plum',
  callback = function() vim.treesitter.start() end,
})
```

Then run `:TSInstall plum`.

With the older `master` branch:

```lua
vim.filetype.add({ extension = { plum = 'plum' } })

local parsers = require('nvim-treesitter.parsers').get_parser_configs()
parsers.plum = {
  install_info = {
    url = 'https://github.com/plumlang/tree-sitter-plum',
    files = { 'src/parser.c', 'src/scanner.c' },
    branch = 'main',
  },
  filetype = 'plum',
}
```

Run `:TSInstall plum`, and copy this repository's `queries/*.scm` into
`~/.config/nvim/queries/plum/`.

The language server is `plum lsp`; with `nvim-lspconfig` or
`vim.lsp.config`, run it for the `plum` filetype with `plum.toml` as a root
marker.

### Helix

Add the language and the grammar to `~/.config/helix/languages.toml`:

```toml
[[language]]
name = "plum"
scope = "source.plum"
file-types = ["plum"]
roots = ["plum.toml"]
comment-token = "#"
block-comment-tokens = { start = "#[", end = "]#" }
indent = { tab-width = 4, unit = "    " }
language-servers = ["plum"]

[language-server.plum]
command = "plum"
args = ["lsp"]

[[grammar]]
name = "plum"
source = { git = "https://github.com/plumlang/tree-sitter-plum", rev = "main" }
```

Build the grammar and install the queries:

```sh
hx --grammar fetch
hx --grammar build
mkdir -p ~/.config/helix/runtime/queries/plum
cp queries/*.scm ~/.config/helix/runtime/queries/plum/
```

Pin `rev` to a commit hash for a reproducible build. Helix names some
captures differently (`keyword.control.conditional`, `function.method`), and
it gives a node the *first* capture that matches, where these queries are
written for the last. Highlighting works with the files as they are; a copy
tuned for Helix belongs in its runtime once Plumlang is upstreamed there.

### Zed

A Plumlang extension for Zed, built on this grammar and the `plum lsp`
language server, is coming.

### Node.js

The grammar is on npm as
[`@plumlang/tree-sitter-plum`](https://www.npmjs.com/package/@plumlang/tree-sitter-plum),
for [node-tree-sitter](https://github.com/tree-sitter/node-tree-sitter). It
is the source package: installing it compiles the parser with
`node-gyp`, so it needs a C compiler. The queries come with it.

```sh
npm install tree-sitter @plumlang/tree-sitter-plum
```

```js
import Parser from "tree-sitter";
import Plum from "@plumlang/tree-sitter-plum";

const parser = new Parser();
parser.setLanguage(Plum);
const tree = parser.parse('drop("Hello, {name}!")\n');
console.log(tree.rootNode.toString());
// Plum.HIGHLIGHTS_QUERY holds queries/highlights.scm
```

### Rust

The grammar is published on crates.io as
[`tree-sitter-plumlang`](https://crates.io/crates/tree-sitter-plumlang)
from version 1.0.2 (the name `tree-sitter-plum` there belongs to an
unrelated language). The queries come with it as `HIGHLIGHTS_QUERY`,
`INJECTIONS_QUERY`, `LOCALS_QUERY` and `TAGS_QUERY`.

```sh
cargo add tree-sitter tree-sitter-plumlang
```

```rust
let mut parser = tree_sitter::Parser::new();
parser.set_language(&tree_sitter_plumlang::LANGUAGE.into())?;
let tree = parser.parse("drop(\"Hello, Plumlang!\")\n", None).unwrap();
println!("{}", tree.root_node().to_sexp());
```

### Python

The grammar is published on PyPI as
[`tree-sitter-plum`](https://pypi.org/project/tree-sitter-plum/) from
version 1.0.2, with wheels for Linux, macOS and Windows (CPython 3.10 and
later), for [py-tree-sitter](https://github.com/tree-sitter/py-tree-sitter).

```sh
pip install tree-sitter tree-sitter-plum
```

```python
from tree_sitter import Language, Parser
import tree_sitter_plum

parser = Parser(Language(tree_sitter_plum.language()))
tree = parser.parse(b'drop("Hello, Plumlang!")\n')
print(tree.root_node)
# tree_sitter_plum.HIGHLIGHTS_QUERY holds queries/highlights.scm
```

### Other tools

`tree-sitter.json` declares the file type (`plum`), the scope
(`source.plum`) and the injection regex (`^plum$`), so Markdown and other
grammars can inject Plumlang into code blocks tagged `plum`.

## Development

You need Node.js and a C compiler.

```sh
npm install                       # or: npm install -g tree-sitter-cli
npx tree-sitter generate          # grammar.js -> src/parser.c
npx tree-sitter test              # the corpus in test/corpus/
npx tree-sitter parse file.plum   # print a tree
npx tree-sitter highlight file.plum
script/parse-examples.sh ../plumlang   # every example and test file
script/check-sample.sh ../plumlang/tests/highlight   # the shared sample
```

The Rust and Python bindings have their own tests, which CI runs too:

```sh
cargo test
pip install ".[core]" && python -m unittest discover -s bindings/python/tests
```

`script/check-sample.sh` checks the grammar against Plumlang's shared
highlighting sample ([`tests/highlight/`](https://github.com/plumlang/plumlang/tree/main/tests/highlight)):
every keyword in the lexer is a token here, `sample.plum` parses without
errors, and `queries/highlights.scm` highlights every keyword in it.
Without an argument it downloads the files from plumlang's `main`. CI runs
it on every push and weekly, so a keyword added to the lexer fails here
until the grammar knows it.

The generated `src/` is committed; regenerate it after changing
`grammar.js`, and CI checks that it matches.

Each GitHub release publishes the grammar to npm, crates.io and PyPI
(`.github/workflows/publish.yml`; PyPI and crates.io through trusted
publishing): run `tree-sitter version X.Y.Z` and `tree-sitter generate`,
merge, then create a release tagged `vX.Y.Z`. The workflow stops if the tag
and the manifests disagree, and skips a registry that already has the
version.

The grammar follows the reference lexer (`src/lexer/lexer.c`) and Pratt
parser (`src/parser/parser.c`) of
[plumlang/plumlang](https://github.com/plumlang/plumlang). Where the
reference parser reports an error that is about meaning rather than shape
(chained comparisons, an `if` expression without `else`, a `seed` after
other code, a keyword used as a field name), this grammar accepts the code,
so editors keep a useful tree while you type; `plum check` reports those
errors.

## Licence

Code (the grammar, scanner, generated parser, queries, bindings and tests)
is under `MIT WITH Plumlang-trademarks`, and this documentation under
`CC-BY-4.0 WITH Plumlang-trademarks`; see [LICENSE](LICENSE),
[NOTICE](NOTICE) and [LICENSES/](LICENSES/). The package manifests declare
`MIT`. "Plumlang" and the plum marks are reserved; saying your editor
supports Plumlang is welcome.
