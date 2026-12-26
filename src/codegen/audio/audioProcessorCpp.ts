/**
 * Keeps FastLED's own copy of the block `make_shared` wraps an audio Processor
 * in, for a sketch that creates one itself. An ESP32 or ESP32-S3 function
 * reaches its constants only within 256 KB, and the linker does not bring them
 * closer for this block's destructor: a show of about a hundred patterns
 * stopped on `dangerous relocation: l32r: literal target out of range`.
 */
export const AUDIO_PROCESSOR_EXTERN_CPP =
  'namespace fl { namespace detail { extern template struct InlinedControlBlock<fl::audio::Processor>; } }'
