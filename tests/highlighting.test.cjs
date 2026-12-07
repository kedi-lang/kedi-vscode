const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { Registry, parseRawGrammar, INITIAL } = require('vscode-textmate');
const oniguruma = require('vscode-oniguruma');

const root = path.join(__dirname, '..');
let grammar;
test.before(async () => {
    await oniguruma.loadWASM(fs.readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm')).buffer);
    const registry = new Registry({
        onigLib: Promise.resolve({
            createOnigScanner: patterns => new oniguruma.OnigScanner(patterns),
            createOnigString: text => new oniguruma.OnigString(text),
        }),
        loadGrammar: async scope => scope === 'source.kedi'
            ? parseRawGrammar(fs.readFileSync(path.join(root, 'syntaxes/kedi.tmLanguage.json'), 'utf8'), 'kedi.json')
            : { scopeName: 'source.python', patterns: [{ match: '\\b(print|return)\\b', name: 'keyword.control.python' }] },
    });
    grammar = await registry.loadGrammar('source.kedi');
});

test('syntax fallback is bundled and does not require the language server', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    assert.equal(pkg.contributes.grammars[0].scopeName, 'source.kedi');
    assert.ok(fs.existsSync(path.join(root, pkg.contributes.grammars[0].path)));
    assert.equal(pkg.contributes.configurationDefaults['[kedi]']['editor.semanticHighlighting.enabled'], true);
});

test('all supported directive names highlight, including output and task controls', () => {
    const words = 'agent adapter model fallback effort approval hooks history skills codemode requires budget show tool instructions mcp settings artifacts output subagent max_agents workflow profile capability defer use package import export auto optimize case data test_data metric if else loop task await send interrupt task_group process map'.split(' ');
    for (const word of words) {
        const source = `  > ${word}: value`;
        const { tokens } = grammar.tokenizeLine(source, INITIAL);
        assert.ok(tokens.some(t => source.slice(t.startIndex, t.endIndex) === word && t.scopes.includes('keyword.control.kedi')), word);
    }
});

test('fallback has exactly the same keyword scopes as model', () => {
    const scopes = word => {
        const source = `  > ${word}: openai:backup`;
        return grammar.tokenizeLine(source, INITIAL).tokens.find(
            token => source.slice(token.startIndex, token.endIndex) === word,
        )?.scopes;
    };
    assert.ok(scopes('model').includes('keyword.control.kedi'));
    assert.deepEqual(scopes('fallback'), scopes('model'));
});

test('templates retain capture and input scopes without LSP', () => {
    const source = '>> The capital of <country> is [city: str].';
    const { tokens } = grammar.tokenizeLine(source, INITIAL);
    for (const word of ['country', 'city']) {
        assert.ok(tokens.some(t => source.slice(t.startIndex, t.endIndex) === word && t.scopes.includes('variable.other.kedi')));
    }
});

test('@ captures highlight their procedures without LSP', () => {
    const source = '>> The forecast is [weather @get_weather] or [answer @get_weather | @get_time].';
    const { tokens } = grammar.tokenizeLine(source, INITIAL);
    const scoped = (word, scope) => tokens.some(t => source.slice(t.startIndex, t.endIndex) === word && t.scopes.includes(scope));
    assert.ok(scoped('weather', 'variable.other.kedi'));
    assert.ok(scoped('@get_weather', 'entity.name.function.kedi'));
    assert.ok(scoped('@get_time', 'entity.name.function.kedi'));
});

test('references highlight their names without LSP', () => {
    const source = '>> Compare <<cat>> with <<image(<name>.png)>> [same: bool]';
    const { tokens } = grammar.tokenizeLine(source, INITIAL);
    const scoped = (word, scope) => tokens.some(t => source.slice(t.startIndex, t.endIndex) === word && t.scopes.includes(scope));
    // References color exactly like substitutions.
    const scopesOf = text => tokens.find(t => source.slice(t.startIndex, t.endIndex) === text).scopes;
    assert.ok(scoped('image', 'entity.name.function.kedi'));
    assert.ok(scoped('name', 'meta.interpolation.kedi'));
    const plain = '>> Compare <cat>';
    const plainCat = grammar.tokenizeLine(plain, INITIAL).tokens.find(t => plain.slice(t.startIndex, t.endIndex) === 'cat');
    assert.deepEqual(plainCat.scopes, scopesOf('cat'));
    const invoke = '[x] << Describe <<cat>>.';
    const invokeTokens = grammar.tokenizeLine(invoke, INITIAL).tokens;
    assert.ok(invokeTokens.every(t => invoke.slice(t.startIndex, t.endIndex) !== '<< Describe'));
});

test('comments and fenced Python do not become Kedi directives', () => {
    for (const first of ['###', '```python']) {
        const state = grammar.tokenizeLine(first, INITIAL).ruleStack;
        const { tokens } = grammar.tokenizeLine('> output: str', state);
        assert.ok(tokens.every(t => !t.scopes.includes('keyword.control.kedi')));
    }
    const { tokens } = grammar.tokenizeLine('>> Please use output and model in the explanation.', INITIAL);
    assert.ok(tokens.filter(t => t.scopes.includes('keyword.control.kedi')).length === 1);
});

test('arrows and comparisons in template text are not substitutions (kedi#340)', () => {
    const source = '>> Plan: a <- b, x <= y, x >= y, a -> <name> [out]';
    const { tokens } = grammar.tokenizeLine(source, INITIAL);
    const interpolated = text => {
        const start = source.indexOf(text);
        return tokens.some(t => t.startIndex < start + text.length && t.endIndex > start
            && t.scopes.includes('meta.interpolation.kedi'));
    };
    for (const text of ['<- b', '<= y', '>= y']) assert.ok(!interpolated(text), text);
    assert.ok(interpolated('name'));
});

