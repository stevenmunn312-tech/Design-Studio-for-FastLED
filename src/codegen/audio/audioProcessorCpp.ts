/**
 * Creates the audio Processor of a sketch that feeds one itself. The sketch
 * keeps it for good, so FastLED's untracked pointer fits. `make_shared` would
 * put a counted block in the sketch: an ESP32-S3 function reaches its constants
 * only within 256 KB, and the linker did not bring them closer for that block's
 * destructor, so a show of about a hundred patterns stopped on
 * `dangerous relocation: l32r: literal target out of range`.
 */
export const CREATE_AUDIO_PROCESSOR_CPP =
  '  if (auto* processor = new (std::nothrow) fl::audio::Processor()) _audioProcessor = fl::make_shared_no_tracking(*processor);'
