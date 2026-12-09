namespace CourtVoiceTranslationSystem.Core;

/// <summary>
/// Joins typed words naturally (port of src/main/typer.js): a leading space unless at a
/// line start or before punctuation, and a capital after a sentence ends.
/// Tracks only what this app typed, so it resets when dictation starts.
/// </summary>
public sealed class TextSpacer
{
    private static readonly Dictionary<string, char> CharAfterKey = new()
    {
        ["enter"] = '\n',
        ["new_paragraph"] = '\n',
        ["delete_line"] = '\n',
        ["space"] = ' ',
        ["delete_word"] = ' ', // Ctrl+Backspace usually leaves the cursor after a space
        ["backspace"] = 'x',   // unknown: assume we're after a letter
    };

    private char? _last; // last character typed this session; null = unknown

    public void Reset() => _last = null;

    /// <summary>Returns the exact text to type for a text item.</summary>
    public string Prepare(OutputItem item)
    {
        if (item.Kind != ItemKind.Text) throw new ArgumentException("not a text item");
        var text = item.Value;
        if (text.Length == 0) return text;
        if (!item.Attach)
        {
            if (_last is '.' or '?' or '!' or '\n') text = char.ToUpperInvariant(text[0]) + text[1..];
            bool needsSpace = _last.HasValue && !char.IsWhiteSpace(_last.Value) && ".,?!:;)]".IndexOf(text[0]) < 0;
            if (needsSpace) text = " " + text;
        }
        _last = text[^1];
        return text;
    }

    /// <summary>Record that a key action was sent.</summary>
    public void AfterKey(string action)
    {
        if (CharAfterKey.TryGetValue(action, out var c)) _last = c;
    }
}
