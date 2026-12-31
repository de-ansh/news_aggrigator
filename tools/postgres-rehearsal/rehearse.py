#!/usr/bin/env python3
"""Disposable, synthetic-only SQLite -> PostgreSQL migration and dump/restore rehearsal.
No input database path, no production connection string, no published ports.
Use a previously installed immutable local test image. This is NOT a cutover tool.
"""
import argparse, base64, datetime as dt, hashlib, json, pathlib, re, sqlite3, subprocess, tempfile, time, uuid, secrets, random

ROOT=pathlib.Path(__file__).resolve().parents[2]
TABLES=['sources','articles','article_content','user_article_state','article_progress','books','book_progress','book_marks','drive_logins','article_marks','collections','collection_books','collection_articles','mutes','article_explanations','listen_queues','learning_progress']
T=1798704000123
OWNER='owner@example.test'
OTHER='other@example.test'

def run(args,*,input=None,timeout=90):
    return subprocess.run(args,input=input,stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True,timeout=timeout).stdout

def ident(value):
    if not re.fullmatch(r'[a-z_][a-z_0-9]*', value): raise ValueError('Unexpected schema identifier')
    return '"'+value+'"'

def fixture(c, full_size=False):
    c.execute('PRAGMA foreign_keys=ON')
    def add(table,**values):
        cols=list(values)
        c.execute(f'INSERT INTO {ident(table)} ({",".join(map(ident,cols))}) VALUES ({",".join("?" for _ in cols)})', tuple(values.values()))
    add('sources',id=17,feed_url='https://example.test/rss',title='Fixture café – 技術',section='Engineering Blogs · 2026',last_fetched_at=T,last_attempt_at=T,last_fetch_outcome='success',last_added_count=1,created_at=T)
    add('articles',id=42,source_id=17,guid='fixture-42',title='Article café',canonical_url='https://example.test/article',published_at=T,status='extracted',language='eng',feed_html='<p>Fixture</p>',feed_media_links='[]',created_at=T)
    add('articles',id=43,source_id=17,title='Pending example',canonical_url='https://example.test/pending',status='pending',attempts=2,next_try_at=T+300000,created_at=T)
    add('article_content',id=91,article_id=42,clean_html='<p>Sample café</p>\n<pre>\\N</pre>',plain_text='Leading "quote"\nsecond line, বাংলা\n\\.\n\\N\r\n\tend\b\f\v',word_count=8,from_feed=0,created_at=T)
    add('user_article_state',id=51,article_id=42,user_email=OWNER,is_read=1,is_starred=1,notes='Private synthetic note\n\\N',read_at=T,starred_at=T)
    add('user_article_state',id=52,article_id=42,user_email=OTHER,is_read=0,is_starred=0,notes=None)
    add('article_progress',id=53,article_id=42,user_email=OWNER,fraction=.42,anchor=6,content_hash='fixture-hash',revision=8,updated_at=T)
    add('books',id=61,user_email=OWNER,drive_file_id='synthetic-drive-book',title='Book café 📚',author='Fixture',mime_type='application/epub+zip',added_at=T)
    add('book_progress',id=62,book_id=61,position='epubcfi(/6/4)',percent=.3333333333333333,finished=0,updated_at=T)
    add('book_marks',id=63,book_id=61,kind='highlight',position='epubcfi(/6/4)',excerpt='Synthetic excerpt',note='Note',color='blue',created_at=T,updated_at=T)
    add('drive_logins',user_email=OWNER,refresh_token='FAKE-ENCRYPTED-FIXTURE-NOT-A-CREDENTIAL',created_at=T,updated_at=T)
    add('article_marks',id=71,article_id=42,user_email=OWNER,position='0-7',excerpt='Leading',note='Fixture note',color='pink',created_at=T,updated_at=T)
    add('collections',id=81,user_email=OWNER,name='Research',name_key='research',created_at=T)
    add('collection_books',collection_id=81,book_id=61)
    add('collection_articles',collection_id=81,state_id=51)
    add('mutes',id=82,user_email=OWNER,kind='source',value='17',created_at=T,paused=1,expires_at=T+86400000)
    add('article_explanations',id=83,article_id=42,main_point='["Synthetic fact"]',key_terms='["fixture"]',plain='Synthetic explanation',input_hash='fixture-hash',created_at=T)
    add('listen_queues',user_email=OWNER,article_ids='[42,43]',revision=4,updated_at=T)
    add('learning_progress',user_email=OWNER,path_id='karpathy-ai-engineering',step_id='micrograd',status='in_progress',notes='Synthetic study note café',revision=2,updated_at=T)
    count=30600 if full_size else 1000
    extracted=25900 if full_size else count
    rng=random.Random(431)
    vocabulary="database transaction retrieval pipeline document context concurrency pattern index implementation engineering storage cache query performance system response memory network retry worker application journal model synthetic fixture statement thread connection runtime schema vector".split()
    for i in range(count):
        aid=1000+i
        # Bounded, varied fictional prose; no external source material.
        plain=f'Synthetic content {i} '+(' '.join(rng.choices(vocabulary,k=1900)) if full_size else 'This is a fixture sentence. '*100)
        html='<p>'+plain+'</p>' if full_size else None
        feed='<p>'+' '.join(rng.choices(vocabulary,k=400))+'</p>' if full_size else None
        add('articles',id=aid,source_id=17,title=f'Synthetic article {i}',canonical_url=f'https://example.test/{aid}',status='extracted' if i<extracted else 'pending',language='eng',published_at=T-i,created_at=T,feed_html=feed)
        if i<extracted:
            add('article_content',id=3000+i,article_id=aid,plain_text=plain,clean_html=html,word_count=1900 if full_size else 500,from_feed=i%2,created_at=T)
    # Deleted high IDs must never be reused after migration.
    high=90000 if full_size else 9000
    add('articles',id=high,source_id=17,title='Deleted fixture',canonical_url='https://example.test/deleted',created_at=T)
    c.execute('DELETE FROM articles WHERE id=?',(high,))
    c.commit()

def normalized(value,kind):
    if value is None:return None
    if kind=='DATETIME':
        if isinstance(value,(int,float)):
            instant=dt.datetime.fromtimestamp(value/1000,dt.timezone.utc)
        elif isinstance(value,str):
            try:
                instant=dt.datetime.fromisoformat(value.replace('Z','+00:00'))
                if instant.tzinfo is None:instant=instant.replace(tzinfo=dt.timezone.utc)
            except ValueError as e:raise ValueError('Invalid timestamp') from e
        else:raise ValueError('Unexpected timestamp')
        return instant.astimezone(dt.timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')
    if kind=='BOOLEAN':
        if value not in (0,1,True,False):raise ValueError('Invalid boolean')
        return bool(value)
    if kind=='INTEGER':
        if not isinstance(value,int) or isinstance(value,bool):raise ValueError('Invalid integer')
        return value
    if kind=='REAL':return float(value)
    if kind=='TEXT':
        if not isinstance(value,str) or '\x00' in value:raise ValueError('Invalid text; cannot silently truncate')
        return value
    raise ValueError('Unsupported type '+kind)

def pg_cell(value):
    # PostgreSQL text COPY: keep all physical record boundaries single-line.
    # Literal backslash-N and backslash-dot must not be NULL/end-of-COPY.
    if value is None:return r'\N'
    if isinstance(value,bool):value='true' if value else 'false'
    return (str(value).replace('\\','\\\\').replace('\t',r'\t').replace('\n',r'\n')
            .replace('\r',r'\r').replace('\b',r'\b').replace('\f',r'\f').replace('\v',r'\v'))

def schema(c):
    tables={r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")}
    if tables!=set(TABLES):raise ValueError('Unexpected SQLite tables; update migration order deliberately')
    return {table:[(r[1],r[2].upper()) for r in c.execute('PRAGMA table_info('+ident(table)+')')] for table in TABLES}

def digest_rows(rows):
    hashes=sorted(hashlib.sha256(json.dumps(row,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()).digest() for row in rows)
    return len(hashes),hashlib.sha256(b''.join(hashes)).hexdigest()

def canonical_field(value,kind,*,pg_digest=False):
    # Hash the complete UTF-8 representation of each TEXT value; the row-level
    # manifest still binds every field to its row and distinguishes NULL from "".
    if kind=='TEXT' and value is not None:
        if pg_digest:
            if not isinstance(value,str) or not re.fullmatch(r'[a-f0-9]{64}',value):
                raise ValueError('Invalid PG text digest')
            return {'text_sha256':value}
        return {'text_sha256':hashlib.sha256(normalized(value,kind).encode('utf-8')).hexdigest()}
    return normalized(value,kind)

def pg_projection(cols):
    return 'json_build_array('+','.join(
        f"encode(sha256(convert_to({ident(col)}, 'UTF8')), 'hex')" if kind=='TEXT' else ident(col)
        for col,kind in cols)+')::text'

def sqlite_manifest(c,columns):
    return {table:digest_rows([canonical_field(v,kind) for v,(_,kind) in zip(row,columns[table])] for row in c.execute('SELECT '+','.join(ident(col) for col,_ in columns[table])+' FROM '+ident(table))) for table in TABLES}

def pg_manifest(container,db,columns,user="postgres"):
    result={}
    for table in TABLES:
        query='SELECT '+pg_projection(columns[table])+' FROM '+ident(table)
        with tempfile.TemporaryFile() as errors:
            with subprocess.Popen(['docker','exec',container,'psql','-X','-U',user,'-d',db,'-A','-t','-v','ON_ERROR_STOP=1','-v','FETCH_COUNT=100','-v','VERBOSITY=verbose','-c',query],stdout=subprocess.PIPE,stderr=errors) as proc:
                def canonical_rows():
                    for raw in proc.stdout:
                        row=json.loads(raw)
                        if len(row)!=len(columns[table]):raise ValueError('PG row shape mismatch')
                        yield [canonical_field(v,kind,pg_digest=True) for v,(_,kind) in zip(row,columns[table])]
                result[table]=digest_rows(canonical_rows())
                if proc.wait(timeout=120)!=0:
                    errors.seek(0)
                    raw=errors.read().decode(errors='replace')
                    code=re.search(r'ERROR:\s+([0-9A-Z]{5}):',raw)
                    raise RuntimeError('PostgreSQL manifest query failed for '+table+((' SQLSTATE '+code[1]) if code else ' (bounded client exited)'))
    return result

def psql(container,db,sql):
    return run(['docker','exec','-i',container,'psql','-X','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1','-q'],input=sql.encode())

def copy_snapshot(c,columns,container,db,user="postgres"):
    # One all-or-nothing transaction. Text COPY escapes every physical line/tab separator; NULL alone is unescaped.
    with tempfile.TemporaryFile() as sql:
        def emit(value):sql.write(value.encode())
        emit("BEGIN;\nSET LOCAL TIME ZONE 'UTC';\n")
        for table in TABLES:
            names=','.join(ident(col) for col,_ in columns[table])
            staging=ident('reader_import_'+table)
            # Stage text as Base64-encoded UTF-8, not arbitrary COPY syntax.
            # Decode in PG in the same transaction; no substitution or truncation.
            emit(f'CREATE TEMP TABLE {staging} ON COMMIT DROP AS SELECT {names} FROM {ident(table)} WITH NO DATA;\n')
            emit(f"COPY {staging} ({names}) FROM STDIN WITH (FORMAT text, NULL '\\N');\n")
            for row in c.execute(f'SELECT {names} FROM {ident(table)}'):
                vals=[]
                for v,(_,kind) in zip(row,columns[table]):
                    value=normalized(v,kind)
                    if kind=='TEXT' and value is not None:
                        value=base64.b64encode(value.encode('utf-8')).decode('ascii')
                    vals.append(pg_cell(value))
                emit('\t'.join(vals)+'\n')
            emit('\\.\n')
            decoded=','.join(f"convert_from(decode({ident(col)}, 'base64'), 'UTF8')" if kind=='TEXT' else ident(col) for col,kind in columns[table])
            emit(f'INSERT INTO {ident(table)} ({names}) SELECT {decoded} FROM {staging};\n')
            emit(f'DROP TABLE {staging};\n')
        for table,seq in c.execute('SELECT name,seq FROM sqlite_sequence'):
            if table not in TABLES or not isinstance(seq,int) or seq<0:raise ValueError('Unexpected sequence')
            emit(f"SELECT setval(pg_get_serial_sequence('{table}','id'), GREATEST({seq},COALESCE((SELECT max(id) FROM {ident(table)}),0),1), {str(seq>0).upper()});\n")
        emit('COMMIT;\n')
        sql.seek(0)
        subprocess.run(['docker','exec','-i',container,'psql','-X','-U',user,'-d',db,'-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-q'],stdin=sql,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,check=True,timeout=1800)

def file_digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()

def main():
    arg=argparse.ArgumentParser(description=__doc__)
    arg.add_argument('--image',required=True,help='immutable local test image ID (sha256:...)')
    arg.add_argument('--prisma',default=str(ROOT/'backend/node_modules/.bin/prisma'))
    arg.add_argument('--full-size',action='store_true',help='Generate a roughly 1 GB fictional corpus')
    arg.add_argument('--memory',default='768m',choices=['768m','1024m','1536m'],help='Bound disposable database memory')
    a=arg.parse_args()
    high=90000 if a.full_size else 9000
    if not re.fullmatch(r'sha256:[a-f0-9]{64}',a.image):raise SystemExit('Pass an immutable local image ID')
    run(['docker','image','inspect',a.image])
    container='reader-pg-rehearsal-'+uuid.uuid4().hex[:12]
    with tempfile.TemporaryDirectory(prefix='reader-pg-rehearsal-') as td:
        p=pathlib.Path(td);source=p/'synthetic.db';pgschema=p/'schema.prisma'
        original=(ROOT/'backend/prisma/schema.prisma').read_text()
        pg=re.sub(r'datasource db \{.*?\n\}', 'datasource db {\n  provider = "postgresql"\n  url = "postgresql://fixture:fixture@127.0.0.1:5432/fixture"\n}',original,count=1,flags=re.S)
        if pg==original:raise ValueError('Cannot derive PostgreSQL schema')
        pgschema.write_text(pg)
        sqlite_ddl=run([a.prisma,'migrate','diff','--from-empty','--to-schema-datamodel',str(ROOT/'backend/prisma/schema.prisma'),'--script']).decode()
        pg_ddl=run([a.prisma,'migrate','diff','--from-empty','--to-schema-datamodel',str(pgschema),'--script']).decode()
        with sqlite3.connect(source) as c:
            c.executescript(sqlite_ddl);fixture(c,a.full_size)
        print(f'SQLite fixture: {source.stat().st_size:,} bytes',flush=True)
        initial=file_digest(source)
        with sqlite3.connect(source.as_uri()+'?mode=ro',uri=True) as c:
            c.execute('PRAGMA query_only=ON')
            assert c.execute('PRAGMA quick_check').fetchall()==[('ok',)]
            assert c.execute('PRAGMA foreign_key_check').fetchall()==[]
            columns=schema(c);expected=sqlite_manifest(c,columns)
            try:
                run(['docker','run','--rm','-d','--name',container,'--label','reader.postgres-rehearsal=synthetic','--network','none','--memory',a.memory,'--cpus','1','-e','POSTGRES_PASSWORD='+secrets.token_hex(24),a.image],timeout=60)
                for _ in range(60):
                    probe=subprocess.run(['docker','exec',container,'pg_isready','-h','127.0.0.1','-U','postgres'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
                    if probe.returncode==0:break
                    time.sleep(.5)
                else:raise RuntimeError('Local rehearsal database not ready')
                version=run(['docker','exec',container,'psql','-X','-U','postgres','-Atc','SHOW server_version']).decode().strip()
                print('Isolated PostgreSQL:',version)
                for db in ['reader_migration','reader_restore']:
                    run(['docker','exec',container,'createdb','-U','postgres',db])
                psql(container,'reader_migration',pg_ddl)
                try:
                    copy_snapshot(c,columns,container,'reader_migration')
                except subprocess.CalledProcessError as e:
                    # Synthetic-only fixture; redact all row data by reporting just process state.
                    state=subprocess.run(['docker','inspect','--format','{{.State.Status}} OOM={{.State.OOMKilled}} Exit={{.State.ExitCode}}',container],capture_output=True,text=True)
                    print('COPY failed:',state.stdout.strip(), 'stderr:', (e.stderr or b'').decode(errors='replace')[:500],flush=True)
                    raise
                assert pg_manifest(container,'reader_migration',columns)==expected,'Migration row/hash mismatch'
                print('PASS: migrated canonical counts and hashes.',flush=True)
                with tempfile.TemporaryFile() as dump:
                    subprocess.run(['docker','exec',container,'pg_dump','-U','postgres','-F','c','reader_migration'],stdout=dump,stderr=subprocess.PIPE,check=True,timeout=1800)
                    print(f'PostgreSQL dump: {dump.tell():,} bytes',flush=True)
                    dump.seek(0)
                    subprocess.run(['docker','exec','-i',container,'pg_restore','-U','postgres','-d','reader_restore','--exit-on-error'],stdin=dump,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,check=True,timeout=1800)
                assert pg_manifest(container,'reader_restore',columns)==expected,'Restore row/hash mismatch'
                assert str(high).encode() == run(['docker','exec',container,'psql','-X','-U','postgres','-d','reader_restore','-Atc',"SELECT last_value FROM articles_id_seq"]).strip()
                result=run(['docker','exec',container,'psql','-X','-U','postgres','-d','reader_restore','-Atc',"INSERT INTO articles(source_id,title,canonical_url) VALUES(17,'Fixture after restore','https://example.test/new') RETURNING id"])
                assert result.splitlines()[0]==str(high+1).encode(),result
                print(f'PASS: {len(expected)} tables, {sum(n for n,_ in expected.values())} rows, per-table canonical SHA-256 parity after copy and pg_dump/pg_restore; next article ID {high+1}.')
                # An extraction transaction holds an article-content row for four seconds;
                # a separate connection must still read the saved state and update another owner's progress.
                writer=subprocess.Popen(['docker','exec',container,'psql','-X','-U','postgres','-d','reader_restore','-v','ON_ERROR_STOP=1','-c',
                    "SET application_name='reader_rehearsal_writer'; BEGIN; UPDATE article_content SET plain_text='temporary fixture' WHERE article_id=42; SELECT pg_sleep(4); ROLLBACK;"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
                try:
                    for _ in range(40):
                        observed=run(['docker','exec',container,'psql','-X','-U','postgres','-d','reader_restore','-Atc',"SELECT count(*) FROM pg_stat_activity WHERE application_name='reader_rehearsal_writer' AND wait_event='PgSleep'"])
                        if observed.strip()==b'1':break
                        time.sleep(.05)
                    else:raise AssertionError('Did not observe held transaction')
                    started=time.monotonic()
                    read=run(['docker','exec',container,'psql','-X','-U','postgres','-d','reader_restore','-Atc',"SET statement_timeout='1500ms'; SELECT count(*) FROM user_article_state WHERE user_email='owner@example.test' AND is_starred=true; UPDATE article_progress SET revision=revision+1 WHERE user_email='owner@example.test';"])
                    elapsed=(time.monotonic()-started)*1000
                    assert b'\n1\n' in read,read
                    assert writer.poll() is None and elapsed<3000,'Reader was blocked by extraction'
                    print(f'PASS: independent read and progress write finished in {elapsed:.0f}ms during a held extraction transaction.')
                finally:
                    assert writer.wait(timeout=15)==0

            finally:
                subprocess.run(['docker','rm','-f','-v',container],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=30)
        assert file_digest(source)==initial,'Source modified'
        with sqlite3.connect(source.as_uri()+'?mode=ro',uri=True) as c:assert sqlite_manifest(c,columns)==expected
        print('PASS: original SQLite file byte-identical and independently readable; rollback baseline retained.')
if __name__=='__main__':main()
