#!/usr/bin/env python3
"""Test the actual PostgreSQL backend image and restricted role in an isolated network."""
import argparse, json, os, pathlib, re, secrets, subprocess, tempfile, time, uuid
ROOT=pathlib.Path(__file__).resolve().parents[2]
def run(cmd, **kwargs):
    return subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=kwargs.pop('timeout', 90), **kwargs).stdout
def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--db-image',required=True)
    p.add_argument('--app-image',required=True)
    a=p.parse_args()
    for image in (a.db_image,a.app_image):
        if not re.fullmatch(r'sha256:[a-f0-9]{64}',image):raise SystemExit('Only local immutable images are allowed')
        run(['docker','image','inspect',image])
    token=uuid.uuid4().hex[:12]; network='reader-pg-net-'+token; db='reader-pg-backup-fixture-'+token; app='reader-pg-app-'+token
    owner='owner@example.test'; password=secrets.token_hex(24)
    try:
        run(['docker','network','create','--internal',network])
        env={**os.environ,'POSTGRES_PASSWORD':secrets.token_hex(24)}
        run(['docker','run','--rm','-d','--name',db,'--network',network,'--memory','1024m','--cpus','1','-e','POSTGRES_PASSWORD','-e','POSTGRES_USER=reader_admin','-e','POSTGRES_DB=reader',a.db_image],env=env)
        for _ in range(60):
            if subprocess.run(['docker','exec',db,'pg_isready','-q','-h','127.0.0.1','-U','reader_admin','-d','reader'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0:break
            time.sleep(.5)
        else:raise RuntimeError('DB did not become ready')
        ddl=run(['docker','run','--rm','--network','none','--entrypoint','sh',a.app_image,'-c','node_modules/.bin/prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script'],timeout=90)
        sql=ddl + f"""
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE CONNECT ON DATABASE reader FROM PUBLIC;
CREATE ROLE reader_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD '{password}';
GRANT CONNECT ON DATABASE reader TO reader_app;
GRANT USAGE ON SCHEMA public TO reader_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO reader_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO reader_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO reader_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO reader_app;
INSERT INTO sources(type,feed_url,title) VALUES('manual','https://example.test/fixture','Synthetic source');
INSERT INTO articles(source_id,title,canonical_url,status,language) VALUES(1,'Synthetic article','https://example.test/article','extracted','eng');
INSERT INTO user_article_state(article_id,user_email,is_starred) VALUES(1,'{owner}',true);
""".encode()
        run(['docker','exec','-i',db,'psql','-X','-U','reader_admin','-d','reader','-v','ON_ERROR_STOP=1'],input=sql)
        # Application role must not own schema, create roles, create tables, or truncate data.
        permissions=run(['docker','exec',db,'psql','-X','-U','reader_admin','-d','reader','-Atc',
          "SELECT rolsuper OR rolcreatedb OR rolcreaterole OR has_schema_privilege(rolname,'public','CREATE') OR has_table_privilege(rolname,'articles','TRUNCATE') FROM pg_roles WHERE rolname='reader_app'"]).strip()
        assert permissions==b'f'
        env={**os.environ,'DATABASE_URL':f'postgresql://reader_app:{password}@{db}:5432/reader'}
        run(['docker','run','--rm','-d','--name',app,'--network',network,'--memory','1024m','--cpus','1','-e','DATABASE_URL','-e',f'ADMIN_EMAIL={owner}','-e','FETCH_CRON=0 0 1 1 *','-e','EXTRACT_CRON=0 0 1 1 *',a.app_image],env=env)
        def req(path,method='GET',email=None,payload=None):
            js="""const [path,method,email,payload]=process.argv.slice(1);const headers=email?{'x-forwarded-email':email}:{};if(payload)headers['content-type']='application/json'; const res=await fetch('http://127.0.0.1:4000'+path,{method,headers,body:payload||undefined});console.log(JSON.stringify({status:res.status,body:await res.json()}));"""
            return json.loads(run(['docker','exec',app,'node','--input-type=module','-e',js,path,method,email or '',json.dumps(payload) if payload is not None else ''],timeout=15))
        for _ in range(70):
            try:
                if req('/healthz')['status']==200:break
            except (subprocess.CalledProcessError,subprocess.TimeoutExpired):pass
            time.sleep(.5)
        else:raise RuntimeError('Actual backend image failed readiness')
        assert req('/api/me')['status']==401
        assert req('/api/me',email=owner)['body']['email']==owner
        assert req('/api/me',email='other@example.test')['status']==403
        # Explicit DB-backed feed path, actual HTTP auth + restricted SQL role.
        result=req('/api/articles',email=owner)
        assert result['status']==200 and any(x['title']=='Synthetic article' and x['is_starred']==1 for x in result['body'])
        assert req('/api/articles',email='other@example.test')['status']==403
        print('PASS: actual app image starts on restricted PostgreSQL role, authenticates requests, and serves DB-backed feed.',flush=True)
        with tempfile.TemporaryDirectory(prefix='reader-pg-backup-test-') as td:
            dump=pathlib.Path(td)/'fixture.dump'
            out=subprocess.run(['python3',str(ROOT/'tools/postgres-backup/verified-backup.py'),'--source',db,'--image',a.db_image,'--output',str(dump)],capture_output=True,timeout=300)
            if out.returncode:raise RuntimeError(out.stderr.decode())
            assert dump.stat().st_size>0 and dump.stat().st_mode & 0o777 == 0o600
            print(out.stdout.decode().strip(),flush=True)
            # Invalid schema must fail closed without publishing a partial dump.
            run(['docker','exec',db,'psql','-X','-U','reader_admin','-d','reader','-c','CREATE TABLE unexpected_fixture(id int)'])
            denied=pathlib.Path(td)/'denied.dump'
            rejected=subprocess.run(['python3',str(ROOT/'tools/postgres-backup/verified-backup.py'),'--source',db,'--image',a.db_image,'--output',str(denied)],capture_output=True,timeout=300)
            assert rejected.returncode!=0 and not denied.exists()
            print('PASS: schema mismatch rejects backup without publishing a file.',flush=True)
        # Losing the DB must not leave a falsely healthy app or switch back to SQLite.
        run(['docker','stop',db])
        assert req('/healthz')['status']==503
        print('PASS: PostgreSQL unavailable -> API readiness 503; no SQLite fallback.')
    finally:
        for name in (app,db):subprocess.run(['docker','rm','-f','-v',name],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        subprocess.run(['docker','network','rm',network],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
if __name__=='__main__':main()
