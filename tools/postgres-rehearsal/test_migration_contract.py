import sqlite3, unittest
from rehearse import pg_cell, normalized, digest_rows, schema
class CopyContract(unittest.TestCase):
    def test_null_and_text_null_marker_are_different(self):
        self.assertEqual(pg_cell(None),r'\N')
        self.assertEqual(pg_cell(r'\N'),r'\\N')
    def test_every_physical_separator_is_escaped(self):
        value='first\n\\.\r\n\tsecond\b\f\v\\N'
        escaped=pg_cell(value)
        self.assertEqual(escaped,r'first\n\\.\r\n\tsecond\b\f\v\\N')
        self.assertNotIn('\n',escaped)
        self.assertNotIn('\r',escaped)
        self.assertNotIn('\t',escaped)
    def test_unicode_and_quotes_are_preserved(self):
        self.assertEqual(pg_cell('café বাংলা "quoted"'),'café বাংলা "quoted"')
    def test_normalization_rejects_nul_and_invalid_boolean(self):
        with self.assertRaises(ValueError):normalized('private\x00data','TEXT')
        with self.assertRaises(ValueError):normalized(2,'BOOLEAN')
    def test_order_independent_manifest_but_no_missing_or_mutated_row(self):
        self.assertEqual(digest_rows([[1,'a'],[2,'b']]),digest_rows([[2,'b'],[1,'a']]))
        self.assertNotEqual(digest_rows([[1,'a'],[2,'b']]),digest_rows([[2,'b']]))
        self.assertNotEqual(digest_rows([[1,'a']]),digest_rows([[1,'b']]))
    def test_unknown_schema_rejected(self):
        with sqlite3.connect(':memory:') as c:
            c.execute('CREATE TABLE unexpected(id integer)')
            with self.assertRaises(ValueError):schema(c)
if __name__=='__main__':unittest.main()
