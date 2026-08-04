import re


class TextCleaner:
    """Cleans and normalizes raw text extracted from documents."""

    def clean(self, text: str) -> str:
        if not text:
            return ""

        # 1. Normalize line breaks to standard newlines
        cleaned = text.replace("\r\n", "\n").replace("\r", "\n")

        # 2. Strip horizontal spaces surrounding newlines
        cleaned = re.sub(r"[ \t]*\n[ \t]*", "\n", cleaned)

        # 3. Collapse multiple vertical spaces
        cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)

        # 4. Collapse multiple horizontal spaces and tabs into a single space
        cleaned = re.sub(r"[ \t]+", " ", cleaned)

        # 5. Remove control characters/non-printable characters (except newline/tab)
        cleaned = "".join(ch for ch in cleaned if ch.isprintable() or ch in {"\n", "\t"})

        # 6. Trim leading and trailing whitespace
        return cleaned.strip()
