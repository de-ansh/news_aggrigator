#!/usr/bin/env python3
"""Grant only Reader application DML on an isolated/restored Reader PG database.
Credentials are read from a private env file and passed only via stdin to psql.
Run once, before allowing application writes. No plaintext credentials in logs.
"""
import argparse,pathlib,re,subprocess,urllib.parse
def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--env',required=True,type=pathlib.Path);p.add_argument('--image',required=True);p.add_argument('--container',default='news-reader-postgres')
    a=p.parse_args()
    if a.container!='news-reader-postgres' and not re.fullmatch(r'reader-pg-backup-fixture-[a-f0-9]{12}',a.container):raise ValueError('Refusing unrelated target')
    if not re.fullmatch(r'sha256:[a-f0-9]{64}',a.image):raise ValueError('Immutable image required')
    if subprocess.run(['docker','inspect',a.container,'--format','{{.Image}}'],check=True,capture_output=True,text=True).stdout.strip()!=a.image:raise ValueError('Image mismatch')
    if a.env.is_symlink() or not a.env.is_file() or a.env.stat().st_mode&0o077:raise ValueError('Private app environment required')
    lines=a.env.read_text().splitlines()
    if len(lines)!=1 or not lines[0].startswith('DATABASE_URL='):raise ValueError('Unexpected environment layout')
    u=urllib.parse.urlsplit(lines[0].split('=',1)[1])
    if u.scheme!='postgresql' or u.username!='reader_app' or u.hostname!='reader-db' or u.port!=5432 or u.path!='/reader' or not re.fullmatch(r'[a-f0-9]{64}',u.password or ''):raise ValueError('Unexpected Reader credential shape')
    sql=f"""BEGIN;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE CONNECT ON DATABASE reader FROM PUBLIC;
CREATE ROLE reader_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD '{u.password}';
GRANT CONNECT ON DATABASE reader TO reader_app;
GRANT USAGE ON SCHEMA public TO reader_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO reader_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO reader_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO reader_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO reader_app;
COMMIT;
"""
    prefix=['docker','exec','-i',a.container,'psql','-X','-q','-v','ON_ERROR_STOP=1','-U','reader_admin','-d','reader']
    subprocess.run(prefix,check=True,input=sql.encode(),capture_output=True,timeout=90)
    status=subprocess.run(prefix+['-Atc',"SELECT rolsuper OR rolcreatedb OR rolcreaterole OR has_schema_privilege(rolname,'public','CREATE') OR has_table_privilege(rolname,'articles','TRUNCATE') FROM pg_roles WHERE rolname='reader_app'"],check=True,capture_output=True,timeout=90).stdout.strip()
    if status!=b'f':raise ValueError('App role elevated')
    print('PASS: private Reader-only application role, no schema/role/admin/TRUNCATE privileges.')
if __name__=='__main__':
    try:main()
    except (ValueError,RuntimeError) as exc:raise SystemExit(str(exc)) from None
    except Exception as exc:raise SystemExit('Role provisioning failed: '+type(exc).__name__) from None
