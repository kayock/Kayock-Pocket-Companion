from server import memory as mem


def test_facts_and_messages(tmp_path, monkeypatch):
    monkeypatch.setattr(mem, "DB_PATH", tmp_path / "t.db")
    mem.init_db()
    mem.add_message("user", "hello", "dev1")
    mem.add_message("assistant", "hi", "dev1")
    hist = mem.recent_messages(10, "dev1")
    assert len(hist) == 2
    f = mem.add_fact("Eric likes local AI", device_id="dev1")
    assert f["content"].startswith("Eric")
    assert mem.list_facts()
    assert mem.extract_remember_command("remember that tea at 7") == "tea at 7"
