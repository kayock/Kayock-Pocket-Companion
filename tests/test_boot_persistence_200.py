from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_deploy_unit_templates_load_persistent_env_and_restart():
    for name in [
        "deploy/kayock-pocket-companion.service",
        "deploy/kayock-pocket-companion-tls.service",
    ]:
        text = (ROOT / name).read_text(encoding="utf-8")
        assert "StartLimitIntervalSec=0" in text, name
        assert "EnvironmentFile=-%h/Kayock-Pocket-Companion/data/kpc-ultra.env" in text, name
        assert "Restart=always" in text, name
        assert "WantedBy=default.target" in text, name


def test_deploy_and_rollback_install_preserve_systemd_units():
    deploy = (ROOT / "scripts" / "deploy_looi_ultra.sh").read_text(encoding="utf-8")
    rollback = (ROOT / "scripts" / "rollback_looi_ultra.sh").read_text(encoding="utf-8")
    assert "systemd-user" in deploy and "systemd-user" in rollback
    assert 'cp -a "$ROOT/deploy/kayock-pocket-companion.service"' in deploy
    assert 'cp -a "$ROOT/deploy/kayock-pocket-companion-tls.service"' in deploy
    assert "systemctl --user daemon-reload" in deploy
    assert "systemctl --user enable kayock-pocket-companion.service" in deploy
    assert "Linger" in deploy and "kpc-ultra.env" in deploy
    assert "systemctl --user daemon-reload" in rollback
    assert "BACKUP/systemd-user" in rollback
    assert "systemctl --user enable kayock-pocket-companion.service" in rollback
