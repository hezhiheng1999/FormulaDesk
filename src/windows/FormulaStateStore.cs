using System;
using System.IO;
using System.Text;

namespace FormulaDesk
{
    internal static class FormulaStateStore
    {
        internal const string FileName = "FormulaDesk.last-formula.json";
        const int Limit = 1024 * 1024;
        static readonly UTF8Encoding Utf8 = new UTF8Encoding(false, true);

        // Store a single JSON string, as encoded by the editor. Keeping the encoding
        // also preserves lone UTF-16 surrogates and avoids .NET JSON date coercion.
        static void Validate(string text)
        {
            if (text == null || text.Length < 2 || text[0] != '"' || text[text.Length - 1] != '"')
                throw InvalidRecord();
            if (Utf8.GetByteCount(text) > Limit)
                throw new InvalidDataException("公式关窗记录超过 1 MiB。");
            int end = text.Length - 1;
            for (int i = 1; i < end; i++)
            {
                char c = text[i];
                if (c == '"' || c < ' ') throw InvalidRecord();
                if (c != '\\') continue;
                if (++i == end) throw InvalidRecord();
                if (text[i] == 'u')
                {
                    if (end - i <= 4) throw InvalidRecord();
                    for (int digit = 0; digit < 4; digit++)
                        if (!Uri.IsHexDigit(text[++i])) throw InvalidRecord();
                }
                else if ("\"\\/bfnrt".IndexOf(text[i]) < 0) throw InvalidRecord();
            }
        }

        static InvalidDataException InvalidRecord()
        {
            return new InvalidDataException("公式关窗记录不是完整的 JSON 字符串。");
        }

        internal static string Read(string path)
        {
            try
            {
                using (var file = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
                {
                    if (file.Length > Limit) throw new InvalidDataException("公式关窗记录超过 1 MiB。");
                    var bytes = new byte[(int)file.Length];
                    int used = 0;
                    while (used < bytes.Length)
                    {
                        int count = file.Read(bytes, used, bytes.Length - used);
                        if (count == 0) throw new EndOfStreamException("公式关窗记录读取不完整。");
                        used += count;
                    }
                    string text = Utf8.GetString(bytes);
                    Validate(text);
                    return text;
                }
            }
            catch (FileNotFoundException) { return null; }
            catch (DecoderFallbackException error)
            {
                throw new InvalidDataException("公式关窗记录包含无效的 UTF-8 编码。", error);
            }
        }

        internal static void WriteAtomic(string path, string latexJson)
        {
            Validate(latexJson);
            byte[] bytes = Utf8.GetBytes(latexJson);
            string temp = Path.Combine(Path.GetDirectoryName(path),
                ".formuladesk-" + Guid.NewGuid().ToString("N") + ".tmp");
            bool created = false;
            try
            {
                using (var file = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    created = true;
                    file.Write(bytes, 0, bytes.Length);
                    file.Flush(true);
                }
                if (File.Exists(path)) File.Replace(temp, path, null);
                else File.Move(temp, path);
                created = false;
            }
            finally { if (created) File.Delete(temp); }
        }
    }
}
