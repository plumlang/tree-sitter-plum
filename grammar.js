/**
 * @file Tree-sitter grammar for Plumlang
 * @author Elixpo and the Plumlang contributors <hello@elixpo.com>
 * @license MIT
 *
 * Mirrors the reference implementation in plumlang/plumlang: the lexer
 * (src/lexer/lexer.c) and the Pratt parser (src/parser/parser.c).
 *
 * Newlines end statements. The reference lexer drops a newline inside an
 * open `(`, `[` or string interpolation, and after a token that cannot end
 * a statement (a binary operator, `,`, `.`, `{`, `->`, `=>`, ...). Here the
 * external scanner (src/scanner.c) emits a `_newline` token only where the
 * grammar can end a statement, which gives the same result: inside brackets
 * and after an operator a newline is never valid, so it is skipped as
 * whitespace. `else`, `catch` and `finally` may start the line after a `}`,
 * so the scanner does not end the statement before them, nor before a line
 * that starts with `.name` or `?.name`, which continues a method chain
 * (spec 2.3).
 */

/// <reference types="tree-sitter-cli/dsl" />
// @ts-check

// Binding powers, lowest first (spec 4.8, parser.c PREC_*).
const PREC = {
  lambda: -1,
  coalesce: 1, // ??
  or: 2, // or (and the operand of a `try` expression)
  and: 3, // and
  not: 4, // not (prefix)
  compare: 5, // == != < <= > >= is in
  range: 6, // .. ..=
  bit_or: 7, // |
  bit_xor: 8, // ^
  bit_and: 9, // &
  shift: 10, // << >>
  term: 11, // + -
  factor: 12, // * / // %
  unary: 13, // - ~ (prefix)
  power: 14, // ** (right to left)
  as: 15, // as
  postfix: 16, // calls, indexing, fields
};

const IDENT = /[A-Za-z_][A-Za-z0-9_]*/;

/**
 * Items separated by commas, with an optional trailing comma.
 * @param {RuleOrLiteral} rule
 */
function commaSep(rule) {
  return optional(commaSep1(rule));
}

/**
 * @param {RuleOrLiteral} rule
 */
function commaSep1(rule) {
  return seq(rule, repeat(seq(',', rule)), optional(','));
}

/**
 * A body of items, each ending at a newline (the last may end at the `}`).
 * @param {GrammarSymbols<string>} $
 * @param {RuleOrLiteral} item
 */
function lines($, item) {
  return seq(repeat(seq(item, $._newline)), optional(item));
}

export default grammar({
  name: 'plum',

  externals: $ => [
    $._newline,
    $._string_content,
    $._triple_string_content,
    $.block_comment,
    $._error_sentinel,
  ],

  extras: $ => [$.comment, $.doc_comment, $.block_comment, /\s/],

  word: $ => $.identifier,

  supertypes: $ => [$._statement, $._expression, $._type],

  inline: $ => [$._member, $._primary_expression, $._name],

  conflicts: $ => [
    // `(x)` may be a parenthesized name or the parameters of `(x) => ...`.
    [$._expression, $.lambda_parameter],
    // `Channel[` starts `Channel[T](...)` or an index: the `](` decides.
    [$._expression, $.channel_type],
  ],

  rules: {
    source_file: $ => lines($, $._statement),

    // ------------------------------------------------------------------
    // Statements
    // ------------------------------------------------------------------

    _statement: $ => choice(
      $.seed_statement,
      $.variable_declaration,
      $.constant_declaration,
      $.function_declaration,
      $.tree_declaration,
      $.trait_declaration,
      $.kind_declaration,
      $.foreign_declaration,
      $.for_statement,
      $.while_statement,
      $.try_statement,
      $.return_statement,
      $.throw_statement,
      $.break_statement,
      $.continue_statement,
      $.assignment_statement,
      $.expression_statement,
    ),

    block: $ => seq('{', lines($, $._statement), '}'),

    expression_statement: $ => $._expression,

    assignment_statement: $ => seq(
      field('left', $._expression),
      field('operator', choice(
        '=', '+=', '-=', '*=', '/=', '//=', '%=', '**=',
        '&=', '|=', '^=', '<<=', '>>=',
      )),
      field('right', $._expression),
    ),

    // seed math | seed net.http as web | seed math { sqrt, PI } | seed ./models/user
    seed_statement: $ => seq(
      'seed',
      field('path', choice($.module_path, $.relative_path)),
      optional(seq('as', field('alias', $.identifier))),
      optional(field('names', $.import_list)),
    ),

    module_path: $ => seq($.identifier, repeat(seq('.', $.identifier))),

    // `./a/b` and `../lib/x`; a segment may be spelled like a keyword.
    relative_path: _ => token(seq(
      repeat1(choice('./', '../')),
      IDENT,
      repeat(seq('/', IDENT)),
    )),

    import_list: $ => seq('{', commaSep1($.identifier), '}'),

    variable_declaration: $ => seq(
      'plant',
      field('name', choice($.identifier, $.tuple_pattern)),
      optional(seq(':', field('type', $._type))),
      '=',
      field('value', $._expression),
    ),

    constant_declaration: $ => seq(
      'root',
      field('name', choice($.identifier, $.tuple_pattern)),
      optional(seq(':', field('type', $._type))),
      '=',
      field('value', $._expression),
    ),

    // branch name(params) -> Result { body } | => expression | (no body, in a trait)
    function_declaration: $ => seq(
      'branch',
      field('name', $.identifier),
      field('parameters', $.parameters),
      optional(seq('->', field('return_type', $._type))),
      optional(choice(
        field('body', $.block),
        seq('=>', field('body', $._expression)),
      )),
    ),

    parameters: $ => seq('(', commaSep($.parameter), ')'),

    parameter: $ => seq(
      field('name', $.identifier),
      ':',
      field('type', $._type),
      optional(seq('=', field('default', $._expression))),
    ),

    // tree Name : Parent, Trait { fields and methods }
    tree_declaration: $ => seq(
      'tree',
      field('name', alias($.identifier, $.type_identifier)),
      optional(field('supertypes', $.supertypes)),
      field('body', $.tree_body),
    ),

    trait_declaration: $ => seq(
      'trait',
      field('name', alias($.identifier, $.type_identifier)),
      optional(field('supertypes', $.supertypes)),
      field('body', $.tree_body),
    ),

    supertypes: $ => seq(':', $._type, repeat(seq(',', $._type))),

    tree_body: $ => seq('{', lines($, $._member), '}'),

    _member: $ => choice(
      $.field_declaration,
      alias($.function_declaration, $.method_declaration),
    ),

    field_declaration: $ => seq(
      field('name', $.identifier),
      ':',
      optional('weak'),
      field('type', $._type),
      optional(seq('=', field('default', $._expression))),
    ),

    // foreign "libm.so.6", "libm.dylib" { branch cos(x: float) -> float }
    // C functions (spec 15). `foreign` is a keyword only here, before a
    // string. The parser takes the block anywhere and any statement in it;
    // what may go where is the checker's to say (E0801, E0802).
    foreign_declaration: $ => seq(
      'foreign',
      field('library', $.string),
      repeat(seq(',', field('library', $.string))),
      field('body', $.block),
    ),

    // kind Name { Case, Case(name: type) } -- cases split by ',' or newlines
    kind_declaration: $ => seq(
      'kind',
      field('name', alias($.identifier, $.type_identifier)),
      field('body', $.kind_body),
    ),

    kind_body: $ => seq(
      '{',
      optional(seq(
        $.kind_case,
        repeat(seq(choice(',', $._newline), $.kind_case)),
        optional(choice(',', $._newline)),
      )),
      '}',
    ),

    kind_case: $ => seq(
      field('name', $.identifier),
      optional(field('parameters', $.parameters)),
    ),

    for_statement: $ => seq(
      'for',
      field('variable', choice($.identifier, $.wildcard, $.tuple_pattern)),
      optional(seq(',', field('variable', choice($.identifier, $.wildcard, $.tuple_pattern)))),
      'in',
      field('iterable', $._expression),
      field('body', $.block),
    ),

    // while x > 0 { ... } | while plant line = ask() { ... }
    while_statement: $ => seq(
      'while',
      field('condition', choice($._expression, $.plant_binding)),
      field('body', $.block),
    ),

    try_statement: $ => seq(
      'try',
      field('body', $.block),
      repeat($.catch_clause),
      optional($.finally_clause),
    ),

    catch_clause: $ => seq(
      'catch',
      field('name', $.identifier),
      optional(seq(':', field('type', $._type))),
      field('body', $.block),
    ),

    finally_clause: $ => seq('finally', field('body', $.block)),

    return_statement: $ => prec.right(seq('return', optional($._expression))),

    // At the start of a statement this is the throw statement; elsewhere a
    // throw is an expression (`x ?? throw E()`, `else => throw E()`).
    throw_statement: $ => prec(1, seq('throw', $._expression)),

    break_statement: _ => 'break',

    continue_statement: _ => 'continue',

    // ------------------------------------------------------------------
    // Expressions
    // ------------------------------------------------------------------

    _expression: $ => choice(
      $._primary_expression,
      $.unary_expression,
      $.binary_expression,
      $.range_expression,
      $.cast_expression,
      $.type_test_expression,
      $.try_expression,
      $.throw_expression,
      $.spawn_expression,
      $.lambda,
    ),

    _primary_expression: $ => choice(
      $.identifier,
      // Keywords in one place only, and names everywhere else.
      alias('foreign', $.identifier),
      alias('Channel', $.identifier),
      $.self,
      $.super,
      $.integer,
      $.float,
      $.string,
      $.raw_string,
      $.boolean,
      $.none,
      $.wildcard,
      $.list,
      $.map,
      $.parenthesized_expression,
      $.tuple,
      $.call_expression,
      $.index_expression,
      $.member_expression,
      $.if_expression,
      $.match_expression,
    ),

    parenthesized_expression: $ => seq('(', $._expression, ')'),

    // (a, b): two or more items; a trailing ',' only after the second.
    tuple: $ => seq(
      '(',
      $._expression,
      repeat1(seq(',', $._expression)),
      optional(','),
      ')',
    ),

    // The names `plant (a, b) = ...` and `for (k, v) in` take a tuple apart into.
    tuple_pattern: $ => seq(
      '(',
      $._tuple_pattern_item,
      repeat1(seq(',', $._tuple_pattern_item)),
      optional(','),
      ')',
    ),

    _tuple_pattern_item: $ => choice($.identifier, $.wildcard, $.tuple_pattern),

    unary_expression: $ => choice(
      prec(PREC.unary, seq(field('operator', choice('-', '~')), field('operand', $._expression))),
      prec(PREC.not, seq(field('operator', 'not'), field('operand', $._expression))),
    ),

    binary_expression: $ => {
      /** @type {[number, RuleOrLiteral][]} */
      const table = [
        [PREC.coalesce, '??'],
        [PREC.or, 'or'],
        [PREC.and, 'and'],
        [PREC.compare, choice('==', '!=', '<', '<=', '>', '>=', 'in')],
        [PREC.bit_or, '|'],
        [PREC.bit_xor, '^'],
        [PREC.bit_and, '&'],
        [PREC.shift, choice('<<', '>>')],
        [PREC.term, choice('+', '-')],
        [PREC.factor, choice('*', '/', '//', '%')],
      ];
      return choice(
        ...table.map(([p, op]) => prec.left(p, seq(
          field('left', $._expression),
          field('operator', op),
          field('right', $._expression),
        ))),
        prec.right(PREC.power, seq(
          field('left', $._expression),
          field('operator', '**'),
          field('right', $._expression),
        )),
      );
    },

    // `step` is a keyword only here: `99..=0 step -1`.
    range_expression: $ => prec.left(PREC.range, seq(
      field('start', $._expression),
      field('operator', choice('..', '..=')),
      field('end', $._expression),
      optional(seq('step', field('step', $._expression))),
    )),

    cast_expression: $ => prec.left(PREC.as, seq(
      field('value', $._expression),
      'as',
      field('type', $._type),
    )),

    type_test_expression: $ => prec.left(PREC.compare, seq(
      field('value', $._expression),
      'is',
      field('type', $._type),
    )),

    // `try int(s) ?? 0` is `(try int(s)) ?? 0`.
    try_expression: $ => prec.right(PREC.or, seq('try', $._expression)),

    // `throw` takes the whole expression after it, as the statement does.
    throw_expression: $ => prec.right(PREC.lambda, seq('throw', $._expression)),

    spawn_expression: $ => prec.right(PREC.postfix, seq('spawn', $._expression)),

    call_expression: $ => choice(
      prec(PREC.postfix, seq(
        field('function', $._expression),
        field('arguments', $.arguments),
      )),
      // Channel[T](...): T is a type, any type (`Channel[int?]()`).
      prec.dynamic(1, seq(
        field('function', alias($.channel_type, $.generic_type)),
        field('arguments', $.arguments),
      )),
    ),

    channel_type: $ => seq(
      field('name', alias('Channel', $.type_identifier)),
      field('arguments', alias($.channel_type_argument, $.type_arguments)),
    ),

    channel_type_argument: $ => seq('[', $._type, ']'),

    arguments: $ => seq('(', commaSep(choice($._expression, $.keyword_argument)), ')'),

    keyword_argument: $ => seq(
      field('name', $._name),
      ':',
      field('value', $._expression),
    ),

    index_expression: $ => prec(PREC.postfix, seq(
      field('object', $._expression),
      '[',
      field('index', choice(
        $._expression,
        alias($.range_from, $.range_expression),
        alias($.range_to, $.range_expression),
      )),
      ']',
    )),

    // xs[1..]: a range without its end, only before a `]` (a slice; the
    // checker allows it nowhere else, E0418).
    range_from: $ => prec.left(PREC.range, seq(
      field('start', $._expression),
      field('operator', '..'),
    )),

    // xs[..3], xs[..=2]: a range from the start, only as a slice.
    range_to: $ => prec.left(PREC.range, seq(
      field('operator', choice('..', '..=')),
      field('end', $._expression),
    )),

    member_expression: $ => prec(PREC.postfix, seq(
      field('object', $._expression),
      field('operator', choice('.', '?.')),
      // pair.0: a tuple's item, by number
      field('field', choice($.identifier, $.integer)),
    )),

    lambda: $ => prec.right(PREC.lambda, seq(
      field('parameters', $.lambda_parameters),
      '=>',
      field('body', choice($.block, $._expression)),
    )),

    lambda_parameters: $ => seq('(', commaSep($.lambda_parameter), ')'),

    lambda_parameter: $ => seq(
      field('name', $._name),
      optional(seq(':', field('type', $._type))),
    ),

    // At the start of a statement this is the if statement; elsewhere it is
    // an if expression, which needs an `else`.
    if_expression: $ => prec.right(seq(
      'if',
      field('condition', choice($._expression, $.plant_binding)),
      field('consequence', $.block),
      optional(seq(
        'else',
        field('alternative', choice($.block, $.if_expression)),
      )),
    )),

    // if plant name = optional { ... }
    plant_binding: $ => seq(
      'plant',
      field('name', $.identifier),
      '=',
      field('value', $._expression),
    ),

    match_expression: $ => seq(
      'match',
      field('value', $._expression),
      field('body', $.match_block),
    ),

    // Arms end at a newline or a `,`, so several fit on one line:
    // `match n { 0 => "none", 1, 2 => "few", else => "many" }`. (In an arm,
    // a `,` between patterns comes before the `=>`, one between arms after
    // its body.) A newline after a `,` is never a token.
    match_block: $ => seq(
      '{',
      repeat(seq($.match_arm, choice(',', $._newline))),
      optional(choice(
        $.match_arm,
        // `else` may follow the last arm without a newline token: the
        // scanner never ends a line before `else`.
        seq(
          optional($.match_arm),
          alias($.else_arm, $.match_arm),
          optional(choice(',', $._newline)),
        ),
      )),
      '}',
    ),

    match_arm: $ => seq(
      field('pattern', $._expression),
      repeat(seq(',', field('pattern', $._expression))),
      '=>',
      field('body', choice($.block, $._statement)),
    ),

    else_arm: $ => seq(
      'else',
      '=>',
      field('body', choice($.block, $._statement)),
    ),

    list: $ => seq(
      '[',
      optional(choice(
        seq(
          $._expression,
          repeat(seq(',', $._expression)),
          optional(seq(',', optional(alias($.range_from, $.range_expression)))),
        ),
        // [1..] parses, as in the reference parser; the checker rejects it
        // (E0418). It may only come last, right before the `]`.
        alias($.range_from, $.range_expression),
      )),
      ']',
    ),

    map: $ => seq(
      '{',
      choice(
        ':',
        seq($.pair, repeat(seq(optional($._newline), ',', $.pair))),
      ),
      // A newline after a ',' is never a token, so the trailing ',' is last.
      optional($._newline),
      optional(','),
      '}',
    ),

    pair: $ => seq(field('key', $._expression), ':', field('value', $._expression)),

    // ------------------------------------------------------------------
    // Types
    // ------------------------------------------------------------------

    _type: $ => choice(
      alias($.identifier, $.type_identifier),
      $.scoped_type,
      $.generic_type,
      $.optional_type,
      $.function_type,
      $.tuple_type,
      $.parenthesized_type,
      alias('none', $.none),
    ),

    // (int, str): a tuple of two or more types
    tuple_type: $ => seq(
      '(',
      $._type,
      repeat1(seq(',', $._type)),
      optional(','),
      ')',
    ),

    // (T) is T: ((int) -> int)? is an optional function
    parenthesized_type: $ => seq('(', $._type, ')'),

    // shapes.Circle: a type from an imported module
    scoped_type: $ => prec(PREC.postfix + 1, seq(
      field('module', $.identifier),
      '.',
      field('name', alias($.identifier, $.type_identifier)),
    )),

    generic_type: $ => prec(PREC.postfix + 1, seq(
      field('name', choice(alias($.identifier, $.type_identifier), $.scoped_type)),
      field('arguments', $.type_arguments),
    )),

    type_arguments: $ => seq('[', commaSep($._type), ']'),

    optional_type: $ => prec(PREC.postfix + 1, seq(
      choice(
        alias($.identifier, $.type_identifier),
        $.scoped_type,
        $.generic_type,
        $.tuple_type,
        $.parenthesized_type,
        alias('none', $.none),
      ),
      '?',
    )),

    function_type: $ => prec.right(seq(
      field('parameters', $.parameter_types),
      '->',
      field('return_type', $._type),
    )),

    parameter_types: $ => seq('(', commaSep($._type), ')'),

    // ------------------------------------------------------------------
    // Literals and names
    // ------------------------------------------------------------------

    identifier: _ => IDENT,

    // A name that may be spelled like a keyword of one place.
    _name: $ => choice(
      $.identifier,
      alias('foreign', $.identifier),
      alias('Channel', $.identifier),
    ),

    self: _ => 'self',

    super: _ => 'super',

    wildcard: _ => '_',

    boolean: _ => choice('good', 'bad', 'true', 'false'),

    none: _ => 'none',

    // 42, 1_000_000, 0xFF, 0o755, 0b1010_0101
    integer: _ => token(choice(
      /0[xX][0-9a-fA-F_]+/,
      /0[oO][0-7_]+/,
      /0[bB][01_]+/,
      /[0-9][0-9_]*/,
    )),

    // 3.14, 1e9, 6.022e23, 2.5e-3 -- digits on both sides of the point
    float: _ => token(choice(
      /[0-9][0-9_]*\.[0-9][0-9_]*([eE][+-]?[0-9_]+)?/,
      /[0-9][0-9_]*[eE][+-]?[0-9_]+/,
    )),

    string: $ => choice(
      seq(
        '"',
        repeat(choice(
          alias($._string_content, $.string_content),
          $.escape_sequence,
          $.interpolation,
        )),
        '"',
      ),
      seq(
        '"""',
        repeat(choice(
          alias($._triple_string_content, $.string_content),
          $.escape_sequence,
          $.interpolation,
        )),
        '"""',
      ),
    ),

    escape_sequence: _ => token.immediate(seq(
      '\\',
      choice(/[ntr0\\"{}]/, /u\{[0-9a-fA-F]{1,6}\}/),
    )),

    // r"C:\dir\" and r"""{"key": 1}""": no escapes and no interpolation.
    // r"..." ends at the next `"` and stays on its line; r"""...""" ends at
    // the first `"""`. The `r` is a prefix only at the start of a token
    // (`bar"x"` is a name and a string), which the longest match gives.
    raw_string: _ => token(choice(
      seq('r"', /[^"\n]*/, '"'),
      seq('r"""', /([^"]|"[^"]|""[^"])*/, '"""'),
    )),

    // "{x}", "{price:.2}", "{name:>6}"
    interpolation: $ => seq(
      '{',
      field('expression', $._expression),
      optional(field('format', $.format_specifier)),
      '}',
    ),

    // `:` and the format text; a `{...}` in it is an expression for the
    // width or the precision: "{name:<{width}}", "{x:>{w}.{p + 1}f}".
    format_specifier: $ => seq(
      token(seq(':', /[^{}"\n]*/)),
      repeat(seq(
        alias($.format_expression, $.interpolation),
        optional($._format_text),
      )),
    ),

    format_expression: $ => seq(
      token.immediate('{'),
      field('expression', $._expression),
      '}',
    ),

    _format_text: _ => token.immediate(prec(1, /[^{}"\n]+/)),

    // `#`, then anything but a second `#`, or `###` and more. (`#[` starts
    // a block comment, which the external scanner sees first.)
    comment: _ => token(seq('#', optional(choice(
      seq(/[^#\n]/, /[^\n]*/),
      seq('##', /[^\n]*/),
    )))),

    // `##` lines document the declaration after them (`###` doesn't).
    doc_comment: _ => token(seq('##', optional(seq(/[^#\n]/, /[^\n]*/)))),
  },
});
