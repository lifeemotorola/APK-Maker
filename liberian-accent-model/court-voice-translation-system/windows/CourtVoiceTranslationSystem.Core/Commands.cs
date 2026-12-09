namespace CourtVoiceTranslationSystem.Core;

/// <summary>Spoken commands and punctuation (same lists as src/speech/commands.js in the Electron app).</summary>
public static class Commands
{
    public sealed record KeyCommand(string Action, string Label, string[] Embedded, string[] Standalone);

    public sealed record SpokenMark(string Mark, string[] Words, bool EndOnly = false);

    // Embedded phrases are unusual in normal speech, so they fire anywhere in a
    // sentence. Standalone ones are common words ("enter the room", "outer
    // space") and only fire when they are the whole phrase.
    public static readonly KeyCommand[] Keys =
    {
        new("delete_word", "DELETE WORD", new[] { "delete previous word", "delete word", "erase word", "scratch word" }, Array.Empty<string>()),
        new("delete_line", "DELETE LINE", new[] { "delete paragraph", "delete line" }, new[] { "clear paragraph", "clear line" }),
        new("backspace", "BACKSPACE", Array.Empty<string>(), new[] { "backspace", "delete character", "delete char" }),
        new("new_paragraph", "NEW PARAGRAPH", new[] { "new paragraph" }, new[] { "double enter" }),
        new("enter", "ENTER", new[] { "new line", "newline" }, new[] { "next line", "enter" }),
        new("space", "SPACE", Array.Empty<string>(), new[] { "space bar", "spacebar", "space" }),
    };

    // EndOnly words have normal meanings ("a period of time"), so they only
    // become punctuation at the end of a phrase.
    public static readonly SpokenMark[] Punctuation =
    {
        new(",", new[] { "comma" }),
        new("?", new[] { "question mark", "questionmark" }),
        new("!", new[] { "exclamation mark", "exclamation point", "exclamationmark" }),
        new(";", new[] { "semicolon", "semi colon" }),
        new(".", new[] { "full stop", "fullstop" }),
        new(".", new[] { "period" }, EndOnly: true),
        new(":", new[] { "colon" }, EndOnly: true),
    };
}
