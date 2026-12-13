from unittest import TestCase

from tree_sitter import Language, Parser
import tree_sitter_plum


class TestLanguage(TestCase):
    def test_can_load_grammar(self):
        try:
            Parser(Language(tree_sitter_plum.language()))
        except Exception:
            self.fail("Error loading Plumlang grammar")

    def test_can_parse(self):
        parser = Parser(Language(tree_sitter_plum.language()))
        tree = parser.parse(b'drop("Hello, Plumlang!")\n')
        self.assertFalse(tree.root_node.has_error)

    def test_queries_are_packaged(self):
        self.assertTrue(tree_sitter_plum.HIGHLIGHTS_QUERY)
