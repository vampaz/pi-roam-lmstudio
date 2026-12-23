## [0.1.0]

### Added

- The `lmstudio.models` model provider kind: discovers the chat and vision models a local LM Studio server lists
  (context window, image input, reasoning), leaves embedding models out, falls back to the OpenAI-compatible
  `/v1/models`, and polls for changes every 15 seconds.
- Refresh models, a Settings face with the address (editable under Configure) and failures, a status line, and the make
  form prefilled with `http://localhost:1234/v1`.
- Model provider tests against a fake LM Studio server.
