import unittest

from fastapi import HTTPException

from app.services.formats import build_formats, select_video, validate_download_format


def stream(format_id, ext, *, width=0, height=0, vcodec="none", acodec="none"):
    return {
        "format_id": format_id,
        "ext": ext,
        "width": width,
        "height": height,
        "vcodec": vcodec,
        "acodec": acodec,
        "protocol": "https",
        "url": "https://example.com/" + format_id,
    }


class DownloadFormatsTest(unittest.TestCase):
    def setUp(self):
        self.audio = stream("audio", "m4a", acodec="aac")
        self.direct = stream("direct", "mp4", width=640, height=360, vcodec="h264", acodec="aac")
        self.portrait = stream("portrait", "mp4", width=720, height=1280, vcodec="h264")
        self.info = {"formats": [self.direct, self.portrait, self.audio]}

    def test_portrait_quality_uses_short_edge_and_merges_audio(self):
        choices = {(item.ext, item.quality) for item in build_formats(self.info, ffmpeg_ready=True)}
        self.assertIn(("mp4", "720"), choices)
        self.assertNotIn(("mp4", "1280"), choices)
        self.assertEqual(
            next(select_video(self.info, "mp4", "720", ffmpeg_ready=True))["requested_formats"],
            [self.portrait, self.audio],
        )

    def test_without_ffmpeg_only_native_outputs_are_listed(self):
        choices = {(item.ext, item.quality) for item in build_formats(self.info, ffmpeg_ready=False)}
        self.assertEqual(choices, {("mp4", "best"), ("mp4", "360"), ("m4a", "best")})

    def test_missing_resolution_never_downloads_a_different_file(self):
        with self.assertRaises(HTTPException) as raised:
            next(select_video(self.info, "mp4", "1080", ffmpeg_ready=True))
        self.assertEqual(raised.exception.status_code, 422)

    def test_audio_codec_and_bitrate_are_validated_together(self):
        self.assertEqual(validate_download_format("audio", "best", "m4a"), ("m4a", "best"))
        self.assertEqual(validate_download_format("audio", "192kbps", None), ("mp3", "192kbps"))
        with self.assertRaises(HTTPException):
            validate_download_format("audio", "320kbps", "m4a")

    def test_video_without_audio_does_not_offer_audio_conversion(self):
        formats = build_formats({"formats": [self.portrait]}, ffmpeg_ready=True)
        self.assertEqual({item.mode for item in formats}, {"video"})
        self.assertEqual(next(select_video({"formats": [self.portrait]}, "mp4", "best", True)), self.portrait)
