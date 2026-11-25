"""Use SUNNY_DB_TESTS=1 for tests against the dedicated local Sunny DB."""

import importlib.util
import json
import os
from pathlib import Path
import subprocess
import secrets
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
MODULE = Path(__file__).resolve().parents[1] / "manage.py"
spec = importlib.util.spec_from_file_location("sunny_db_manage", MODULE)
db = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = db
spec.loader.exec_module(db)


class MigrationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.directory = Path(self.temp.name)
        self.addCleanup(self.temp.cleanup)

    def write(self, name, text="SELECT 1;\n"):
        path = self.directory / name
        path.write_text(text, encoding="utf-8")
        return path

    def test_duplicate_versions_rejected(self):
        self.write("0001_first.sql")
        self.write("0001_other.sql")
        with self.assertRaises(db.DBError):
            db.read_migrations(self.directory)

    def test_gaps_and_missing_first_version_rejected(self):
        self.write("0002_second.sql")
        with self.assertRaises(db.DBError):
            db.read_migrations(self.directory)

    def test_non_sql_psql_commands_and_transaction_control_rejected(self):
        for text in ("\\! echo unsafe\n", "COMMIT;\n", "", "-- comment only",
                     "END;", "ABORT;", "COMMIT WORK;", "COMMIT AND CHAIN;", "SELECT 1; END;",
                     "BEGIN;", "BEGIN WORK;", "START TRANSACTION READ ONLY;", "ROLLBACK;",
                     "/* prefix /* nested */ comment */ END TRANSACTION;", "PREPARE TRANSACTION 'x';",
                     "SELECT 1; \\! id", "SELECT 1 \\gexec", "\\set unsafe on", "\\endif",
                     "SELECT 'safe'; -- comment\n END;", "SELECT $$END;$$; ABORT;",
                     "DO $body$ BEGIN RAISE NOTICE 'END;'; END $body$; COMMIT WORK;"):
            self.write("0001_first.sql", text)
            with self.subTest(text=text), self.assertRaises(db.DBError):
                db.read_migrations(self.directory)

    def test_sql_bodies_strings_identifiers_and_comments_allow_command_like_text(self):
        for text in (
            "DO $$ BEGIN PERFORM 1; END $$;",
            "DO $body$ BEGIN RAISE NOTICE 'end; \\!'; END $body$;",
            "SELECT CASE WHEN true THEN 1 ELSE 0 END AS x;",
            r"SELECT 'a; end \ of story', 'it''s; COMMIT;', '/* not comment */';",
            r"SELECT E'escaped\' quote; END; \\gexec';",
            'SELECT 1 AS "label; END; \\!";',
            "-- END; \\!\nSELECT 1; /* ABORT; /* nested \\gexec */ COMMIT; */",
            r"SELECT '0001.sql' ~ '^[0-9]{4}\.sql$';",
            r"SELECT $$/* not a comment */ END; '\gexec'$$;",
        ):
            self.write("0001_first.sql", text)
            with self.subTest(text=text):
                self.assertEqual(db.read_migrations(self.directory)[0].sql, text)

    def test_unterminated_literals_and_comments_are_rejected(self):
        for text in ("SELECT 'unfinished", 'SELECT "unfinished', "DO $$ unfinished",
                     "SELECT 1; /* outer /* inner */"):
            self.write("0001_first.sql", text)
            with self.subTest(text=text), self.assertRaises(db.DBError):
                db.read_migrations(self.directory)

    def test_non_ascii_identifiers_cannot_hide_transaction_or_psql_commands(self):
        for text in (
            "CREATE TABLE app.bypass_before(id int); SELECT 1 AS 😀$a$; END; "
            "CREATE TABLE app.bypass_after(id int); SELECT 1/0 AS y$a$;",
            "SELECT $é$'$é$;\n\\! touch /tmp/sunny_validator_meta_probe #'",
            "SELECT éE'not escaped\\'; COMMIT; -- '",
        ):
            self.write("0001_first.sql", text)
            with self.subTest(text=text), self.assertRaises(db.DBError):
                db.read_migrations(self.directory)

    def test_non_ascii_dollar_tags_and_identifiers_preserve_literal_boundaries(self):
        for text in ("SELECT $é$'END; \\gexec$é$;", "SELECT $😀$COMMIT; \\!$😀$;",
                     "SELECT $한글$END;$한글$;", "SELECT 1 AS 😀$a$; SELECT 2 AS éE;",
                     "SELECT 1 AS END😀;", "SELECT 1 AS COMMITé;"):
            self.write("0001_first.sql", text)
            with self.subTest(text=text):
                self.assertEqual(db.read_migrations(self.directory)[0].sql, text)

    def test_standard_atomic_function_and_rollback_to_savepoint_are_allowed(self):
        for text in (
            "CREATE FUNCTION app.f() RETURNS int LANGUAGE sql BEGIN ATOMIC SELECT 1; END;",
            "CREATE OR REPLACE FUNCTION app.f() RETURNS int LANGUAGE sql BEGIN ATOMIC "
            "SELECT CASE WHEN true THEN 1 ELSE 0 END; END; SELECT 2;",
            "CREATE FUNCTION app.f() RETURNS int LANGUAGE sql BEGIN ATOMIC SELECT 1 AS end; "
            "SELECT 2 AS case; END;",
            "SAVEPOINT a; SELECT 1; ROLLBACK TO SAVEPOINT a; RELEASE SAVEPOINT a;",
            'SAVEPOINT "END;"; ROLLBACK WORK TO "END;";',
            "SAVEPOINT a; ROLLBACK TRANSACTION TO SAVEPOINT a;",
        ):
            self.write("0001_first.sql", text)
            with self.subTest(text=text):
                self.assertEqual(db.read_migrations(self.directory)[0].sql, text)

    def test_atomic_body_does_not_allow_outer_transaction_termination(self):
        function = "CREATE FUNCTION app.f() RETURNS int LANGUAGE sql BEGIN ATOMIC SELECT 1; END; "
        for suffix in ("END;", "END WORK;", "COMMIT;", "ABORT;", "ROLLBACK WORK;",
                       "PREPARE TRANSACTION 'x';", "\\gexec"):
            self.write("0001_first.sql", function + suffix)
            with self.subTest(suffix=suffix), self.assertRaises(db.DBError):
                db.read_migrations(self.directory)
        self.write("0001_first.sql", function.replace("END; ", "END WORK; "))
        with self.assertRaises(db.DBError):
            db.read_migrations(self.directory)

    def test_integration_setup_refuses_pending_migrations(self):
        first = db.Migration(1, "0001_first.sql", "a" * 64, "SELECT 1;")
        second = db.Migration(2, "0002_second.sql", "b" * 64, "SELECT 2;")
        history = [dict(version=1, name=first.name, checksum=first.checksum)]
        with patch.object(DatabaseIntegrationTests, "settings", None, create=True), \
                patch.object(DatabaseIntegrationTests, "migrations", None, create=True), \
                patch.object(DatabaseIntegrationTests, "initial_history", None, create=True), \
                patch.object(db, "load_settings", return_value={}), \
                patch.object(db, "read_migrations", return_value=[first, second]), \
                patch.object(db, "history", return_value=history):
            with self.assertRaisesRegex(RuntimeError, "pending migrations"):
                DatabaseIntegrationTests.setUpClass()

    def test_applied_sql_edit_changes_checksum(self):
        path = self.write("0001_first.sql")
        before = db.read_migrations(self.directory)
        history = [dict(version=1, name=before[0].name, checksum=before[0].checksum)]
        db.validate_history(before, history)
        path.write_text("SELECT 2;\n")
        with self.assertRaises(db.DBError):
            db.validate_history(db.read_migrations(self.directory), history)

    def test_unknown_renamed_and_incomplete_history_rejected(self):
        self.write("0001_first.sql")
        self.write("0002_second.sql")
        migrations = db.read_migrations(self.directory)
        for history in (
            [dict(version=2, name=migrations[1].name, checksum=migrations[1].checksum)],
            [dict(version=1, name="0001_renamed.sql", checksum=migrations[0].checksum)],
            [dict(version=1, name=migrations[0].name, checksum=migrations[0].checksum),
             dict(version=2, name=migrations[1].name, checksum=migrations[1].checksum),
             dict(version=3, name="0003_unknown.sql", checksum="0" * 64)],
        ):
            with self.subTest(history=history), self.assertRaises(db.DBError):
                db.validate_history(migrations, history)

    def test_local_file_wins_over_ambient_shell_settings(self):
        settings = {"SUNNY_PG_PORT": "5434", **{key: "local-only" for key in db.SECRET_KEYS}}
        with patch.dict(os.environ, {"SUNNY_PG_APP_PASSWORD": "shell-value", "COMPOSE_FILE": "other.yml",
                                      "PGOPTIONS": "unsafe", "KEEP_ME": "yes"}):
            env = db.compose_env(settings)
        self.assertEqual(env["SUNNY_PG_APP_PASSWORD"], "local-only")
        self.assertNotIn("COMPOSE_FILE", env)
        self.assertNotIn("PGOPTIONS", env)
        self.assertEqual(env["KEEP_ME"], "yes")

    def test_secrets_redacted_from_error_detail(self):
        settings = {key: "secret-value" for key in db.SECRET_KEYS}
        self.assertEqual(db.redacted("failed secret-value", settings), "failed [REDACTED]")

    def test_prepare_preserves_unrelated_local_values_and_existing_password(self):
        env_file = self.directory / ".env.local"
        env_file.write_text("OTHER_SETTING=preserve\nSUNNY_PG_APP_PASSWORD=existing-password\n")
        env_file.chmod(0o600)
        with patch.object(db, "ENV_FILE", env_file), patch.object(db, "command") as run:
            run.return_value = subprocess.CompletedProcess([], 0, stdout="", stderr="")
            # load_settings's default path is fixed at definition; use the same parser with the test file.
            original_loader = db.load_settings
            with patch.object(db, "load_settings", side_effect=lambda: original_loader(env_file)):
                db.prepare()
        values = db.read_env(env_file)
        self.assertEqual(values["OTHER_SETTING"], "preserve")
        self.assertEqual(values["SUNNY_PG_APP_PASSWORD"], "existing-password")
        self.assertTrue(values["SUNNY_PG_ADMIN_PASSWORD"])
        self.assertTrue(values["SUNNY_PG_AUTH_PASSWORD"])

    def test_existing_volume_without_credentials_does_not_generate_passwords(self):
        env_file = self.directory / ".env.local"
        env_file.write_text("OTHER_SETTING=preserve\n")
        env_file.chmod(0o600)
        before = env_file.read_bytes()
        with patch.object(db, "ENV_FILE", env_file), patch.object(db, "command") as run:
            run.side_effect = [subprocess.CompletedProcess([], 0, stdout="", stderr=""),
                               subprocess.CompletedProcess([], 0, stdout=db.VOLUME + "\n", stderr="")]
            with self.assertRaises(db.DBError):
                db.prepare()
        self.assertEqual(env_file.read_bytes(), before)


@unittest.skipUnless(os.environ.get("SUNNY_DB_TESTS") == "1", "opt-in local DB integration")
class DatabaseIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.settings = db.load_settings()
        cls.migrations = db.read_migrations()
        cls.initial_history = db.history(cls.settings)
        db.validate_history(cls.migrations, cls.initial_history)
        if not cls.initial_history:
            raise RuntimeError("Apply the foundation migration first")
        if len(cls.initial_history) != len(cls.migrations):
            raise RuntimeError("Apply pending migrations before running integration tests")

    def test_repeat_apply_preserves_history(self):
        output = db.sql(self.settings, db.migration_script(self.migrations))
        self.assertIn("skipped 0001_database_foundation.sql", output)
        self.assertEqual(db.history(self.settings), self.initial_history)

    def test_changed_applied_sql_is_rejected_by_database(self):
        first = self.migrations[0]
        changed = db.Migration(first.version, first.name, "0" * 64, first.sql)
        with self.assertRaisesRegex(db.DBError, "changed applied migration"):
            db.sql(self.settings, db.migration_script([changed, *self.migrations[1:]]))
        self.assertEqual(db.history(self.settings), self.initial_history)

    def test_failed_migration_rolls_back_ddl_and_history(self):
        version = len(self.migrations) + 1
        probe = db.Migration(version, f"{version:04d}_rollback_probe.sql", "1" * 64,
                             "CREATE TABLE app.rollback_probe(id integer); SELECT 1 / 0;")
        with self.assertRaisesRegex(db.DBError, "division by zero"):
            db.sql(self.settings, db.migration_script([*self.migrations, probe]))
        self.assertEqual(db.sql(self.settings, "SELECT to_regclass('app.rollback_probe') IS NULL;"), "t")
        self.assertEqual(db.history(self.settings), self.initial_history)

    def test_future_migration_owns_objects_and_revokes_public_function_execute(self):
        version = len(self.migrations) + 1
        probe = db.Migration(version, f"{version:04d}_owner_probe.sql", "2" * 64, """
            CREATE TABLE app.owner_probe(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY);
            CREATE FUNCTION app.owner_probe_function() RETURNS integer LANGUAGE sql AS 'SELECT 1';
            DO $$ BEGIN
                IF current_user <> 'sunny_owner' OR EXISTS (
                    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                    WHERE n.nspname = 'app' AND c.relname LIKE 'owner_probe%'
                      AND c.relowner <> 'sunny_owner'::regrole
                ) OR (SELECT proowner <> 'sunny_owner'::regrole FROM pg_proc
                      WHERE oid = 'app.owner_probe_function()'::regprocedure) THEN
                    RAISE EXCEPTION 'unexpected probe ownership';
                END IF;
                IF has_function_privilege('sunny_app', 'app.owner_probe_function()', 'EXECUTE')
                   OR has_function_privilege('sunny_auth', 'app.owner_probe_function()', 'EXECUTE') THEN
                    RAISE EXCEPTION 'unexpected PUBLIC function EXECUTE';
                END IF;
                RAISE EXCEPTION 'owner and function defaults verified; rollback probe';
            END $$;
        """)
        with self.assertRaisesRegex(db.DBError, "owner and function defaults verified; rollback probe"):
            db.sql(self.settings, db.migration_script([*self.migrations, probe]))
        self.assertEqual(db.sql(self.settings, "SELECT to_regclass('app.owner_probe') IS NULL "
                                "AND to_regprocedure('app.owner_probe_function()') IS NULL;"), "t")
        self.assertEqual(db.history(self.settings), self.initial_history)

    def test_runtime_permissions_and_ownership_checks(self):
        db.check(self.settings)

    def test_unicode_bypasses_are_rejected_before_any_database_command(self):
        for text in ("CREATE TABLE app.bypass_before(id int); SELECT 1 AS 😀$a$; END; "
                     "CREATE TABLE app.bypass_after(id int); SELECT 1/0 AS y$a$;",
                     "SELECT $é$'$é$;\n\\! touch /tmp/sunny_validator_meta_probe #'"):
            with self.subTest(text=text), tempfile.TemporaryDirectory() as temporary:
                Path(temporary, "0001_probe.sql").write_text(text)
                with patch.object(db, "command", wraps=db.command) as command:
                    with self.assertRaises(db.DBError):
                        db.read_migrations(Path(temporary))
                    command.assert_not_called()
                self.assertEqual(db.sql(self.settings, "SELECT to_regclass('app.bypass_before') IS NULL "
                                        "AND to_regclass('app.bypass_after') IS NULL;"), "t")
                self.assertEqual(db.history(self.settings), self.initial_history)

    def test_standard_atomic_body_and_savepoint_execute_inside_runner_transaction(self):
        suffix = secrets.token_hex(4)
        function, table = f"app.atomic_probe_{suffix}", f"app.savepoint_probe_{suffix}"
        text = f"""CREATE FUNCTION {function}() RETURNS int LANGUAGE sql
            BEGIN ATOMIC SELECT CASE WHEN true THEN 1 ELSE 0 END; END;
            SAVEPOINT a; CREATE TABLE {table}(id int); ROLLBACK TO SAVEPOINT a;
            DO $$ BEGIN
                IF {function}() <> 1 OR to_regclass('{table}') IS NOT NULL THEN
                    RAISE EXCEPTION 'standard body/savepoint failed';
                END IF;
                RAISE EXCEPTION 'standard body and savepoint verified; rollback probe';
            END $$;"""
        with tempfile.TemporaryDirectory() as temporary:
            Path(temporary, "0001_probe.sql").write_text(text)
            parsed = db.read_migrations(Path(temporary))[0]
        version = len(self.migrations) + 1
        probe = db.Migration(version, f"{version:04d}_standard_probe.sql", parsed.checksum, parsed.sql)
        with self.assertRaisesRegex(db.DBError, "standard body and savepoint verified; rollback probe"):
            db.sql(self.settings, db.migration_script([*self.migrations, probe]))
        self.assertEqual(db.sql(self.settings, f"SELECT to_regprocedure('{function}()') IS NULL "
                                f"AND to_regclass('{table}') IS NULL;"), "t")
        self.assertEqual(db.history(self.settings), self.initial_history)

    def test_check_rejects_admin_owned_domain_and_enum_but_allows_owner_types(self):
        for schema, definition in (("app", "DOMAIN {name} AS text"), ("auth", "TYPE {name} AS ENUM ('x')")):
            name = f"{schema}.type_owner_probe_{secrets.token_hex(4)}"
            kind = "DOMAIN" if definition.startswith("DOMAIN") else "TYPE"
            with self.subTest(kind=kind):
                db.sql(self.settings, "CREATE " + definition.format(name=name) + ";")
                try:
                    with self.assertRaisesRegex(db.DBError, "owner"):
                        db.check(self.settings)
                    db.sql(self.settings, f"ALTER {kind} {name} OWNER TO sunny_owner;")
                    db.check(self.settings)
                finally:
                    db.sql(self.settings, f"DROP {kind} {name};")

    def test_session_lock_serializes_migrators(self):
        command = [*db.compose_args(), "exec", "-T", "db", "sh", "-c",
                   'export PGPASSWORD="$POSTGRES_PASSWORD"; exec psql -X -qAt '
                   '-v ON_ERROR_STOP=1 -U sunny_admin -d sunny']
        with subprocess.Popen(command, env=db.compose_env(self.settings), stdin=subprocess.PIPE,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8") as holder:
            holder.stdin.write("SELECT pg_advisory_lock(20261014, 79); SELECT 'locked'; SELECT pg_sleep(3);\n")
            holder.stdin.flush()
            while True:
                line = holder.stdout.readline()
                if line.strip() == "locked":
                    break
                if not line:
                    self.fail("Could not acquire migration lock")
            started = time.monotonic()
            with self.assertRaisesRegex(db.DBError, "lock timeout"):
                db.sql(self.settings, db.migration_script(self.migrations, lock_timeout="500ms"))
            self.assertGreaterEqual(time.monotonic() - started, 0.4)
            holder.stdin.close()
            self.assertEqual(holder.wait(timeout=10), 0)
        self.assertEqual(db.history(self.settings), self.initial_history)

    def test_fresh_official_image_initializes_roles_with_actual_compose_entrypoint(self):
        # Capture resolved config privately; never print its secret environment.
        config = json.loads(db.compose(self.settings, "config", "--format", "json").stdout)
        service = config["services"]["db"]
        name = "sunny-dev-init-test-" + secrets.token_hex(4)
        env = db.compose_env(self.settings)
        env.update(service["environment"])
        args = ["docker", "run", "--rm", "-d", "--name", name, "--network", "none",
                "--tmpfs", "/var/lib/postgresql/data:rw"]
        for key in service["environment"]:
            args.extend(["--env", key])
        for volume in service["volumes"]:
            if volume["type"] == "bind":
                args.extend(["--mount", "type=bind,src=" + volume["source"] +
                             ",dst=" + volume["target"] + ",readonly"])
        args.extend(["--entrypoint", service["entrypoint"][0], service["image"],
                     *service["entrypoint"][1:]])
        db.command(args, settings=self.settings, env=env)
        try:
            deadline = time.monotonic() + 30
            while time.monotonic() < deadline:
                ready = db.command(["docker", "exec", name, "pg_isready", "-h", "127.0.0.1",
                                    "-U", "sunny_admin", "-d", "sunny"], allowed_failure=True)
                if ready.returncode == 0:
                    break
                time.sleep(0.2)
            else:
                self.fail("Fresh initialization did not reach final TCP readiness")
            result = db.command(["docker", "exec", "-i", name, "sh", "-c",
                                 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec psql -X -qAt '
                                 '-v ON_ERROR_STOP=1 -U sunny_admin -d sunny'],
                                settings=self.settings, input_sql="SELECT count(*) FROM pg_roles "
                                "WHERE rolname IN ('sunny_owner','sunny_app','sunny_auth');")
            self.assertEqual(result.stdout.strip(), "3")
        finally:
            # Only this test's no-network container and tmpfs are discarded.
            db.command(["docker", "stop", "--time", "10", name], allowed_failure=True)


if __name__ == "__main__":
    unittest.main()


class ProductionTargetTests(unittest.TestCase):
    def test_explicit_target_uses_container_tls_and_keeps_secrets_out_of_arguments(self):
        settings = {key: "synthetic-private-" + key for key in db.SECRET_KEYS}
        with patch.object(db, "PRODUCTION_TARGET", True), \
                patch.object(db, "COMPOSE_FILE", Path("/srv/sunny/compose.yml")), \
                patch.object(db, "ENV_FILE", Path("/srv/sunny/manage.env")), \
                patch.object(db, "PROJECT", "sunny-production"), patch.object(db, "command") as run:
            db.tcp_sql(settings, "sunny_auth", "SELECT 1;")
            args = run.call_args.args[0]
            self.assertIn("sunny-production", args)
            self.assertIn("/srv/sunny/compose.yml", args)
            self.assertIn("PGSSLMODE=verify-full", args[-1])
            self.assertIn("PGSSLROOTCERT=/certs/ca.crt", args[-1])
            self.assertIn("-h db", args[-1])
            self.assertEqual(run.call_args.kwargs["env"]["PGPASSWORD"], settings["SUNNY_PG_AUTH_PASSWORD"])
            self.assertNotIn(settings["SUNNY_PG_AUTH_PASSWORD"], " ".join(args))

    def test_partial_target_and_lifecycle_actions_are_rejected_before_io(self):
        for flags in (["--project", "production", "check"],
                      ["--compose-file", "/srv/compose.yml", "--project", "production",
                       "--env-file", "/srv/manage.env", "down"]):
            with self.subTest(flags=flags), patch.object(sys, "argv", ["manage.py", *flags]), \
                    patch.object(db, "command") as run, self.assertRaises(SystemExit):
                db.main()
            run.assert_not_called()
