from pathlib import Path

from tokenizers import Tokenizer as Backend


class Tokenizer:
    def __init__(self, folder):
        self.backend = Backend.from_file(str(Path(folder) / "tokenizer.json"))

    def encode(self, text):
        return self.backend.encode(text).ids

    def decode(self, tokens, skip_special_tokens=False):
        return self.backend.decode(tokens, skip_special_tokens=skip_special_tokens)

    def convert_tokens_to_ids(self, token):
        return self.backend.token_to_id(token)
