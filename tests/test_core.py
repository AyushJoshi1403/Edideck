from edideck import core


def words(n=60, step=0.5):
    return [core.Word(f"w{i}" + ("." if i % 12 == 11 else ""), i * step, i * step + 0.4) for i in range(n)]


def test_pick_respects_length_and_overlap():
    clips = core.pick(words(), n=2, lo=5, hi=12)
    assert clips and all(5 <= c.end - c.start <= 12 for c in clips)
    assert all(a.end <= b.start or b.end <= a.start for a in clips for b in clips if a is not b)


def test_ass_has_karaoke_tags():
    out = core.ass(words(8), 0, 4)
    assert "\\k" in out and "Dialogue:" in out


def test_crop_expression_follows_track():
    assert core._crop_x([]) == "(iw-ow)/2"
    assert "if(lt(t" in core._crop_x([[0, 0.3], [1.5, 0.6]])


def test_styles_change_output():
    ws = words(8)
    assert "W0" in core.ass(ws, 0, 4, "pop") and "w0" in core.ass(ws, 0, 4, "bold")


def test_track_speakers_fallback_without_video():
    res = core.track_speakers("nonexistent_video.mp4", 0.0, 5.0)
    assert res["single"] == []
    assert res["dual"] is False
    assert res["left"] == 0.28
    assert res["right"] == 0.72


def test_rerank_keeps_scores_when_llm_unreachable():
    clips = [
        core.Clip(1, 0.0, 22.0, 42.5, "Intro hook", [{"w": "Never", "s": 0.0, "e": 0.4}]),
        core.Clip(2, 25.0, 48.0, 55.0, "Main payoff", [{"w": "Best", "s": 25.0, "e": 25.4}]),
    ]
    ranked = core.rerank(clips, "http://127.0.0.1:9", "nonexistent-model", focus_prompt="coding tips")
    assert [c.id for c in ranked] == [2, 1]
    assert ranked[0].score == 55.0