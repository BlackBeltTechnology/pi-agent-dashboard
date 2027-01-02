;; Stands in for the tinyasr WebAssembly build: same exports, fixed answers, no model.
;; Every push hears "run the", finish delivers "run the tests".
;; Rebuild: wat2wasm tinyasr-stub.wat -o tinyasr-stub.wasm (npm package `wabt`).
;; See change: add-dictation-plugin (test-plan #F5).
(module
  (import "env" "now" (func (result f64)))
  (memory (export "memory") 2)
  (global $top (mut i32) (i32.const 65536))
  (data (i32.const 1024) "[{\"type\":\"partial\",\"open\":[{\"text\":\"run\",\"start\":0,\"end\":1},{\"text\":\"the\",\"start\":1,\"end\":2}],\"tail\":[]}]\00")
  (data (i32.const 2048) "[{\"type\":\"commit\",\"words\":[{\"text\":\"run\",\"start\":0,\"end\":1},{\"text\":\"the\",\"start\":1,\"end\":2},{\"text\":\"tests\",\"start\":2,\"end\":3}]}]\00")
  (func $size (param $n i32) (result i32)
    (i32.and (i32.add (local.get $n) (i32.const 15)) (i32.const -16)))
  (func (export "tinyasr_alloc") (param $n i32) (result i32)
    (local $p i32)
    (local.set $p (global.get $top))
    (global.set $top (i32.add (local.get $p) (call $size (local.get $n))))
    (block $done
      (loop $more
        (br_if $done (i32.le_u (global.get $top) (i32.mul (memory.size) (i32.const 65536))))
        (drop (memory.grow (i32.const 16)))
        (br $more)))
    (local.get $p))
  ;; Blocks are freed in reverse order, so the top moves back.
  (func (export "tinyasr_dealloc") (param $p i32) (param $n i32)
    (if (i32.eq (i32.add (local.get $p) (call $size (local.get $n))) (global.get $top))
      (then (global.set $top (local.get $p)))))
  (func (export "tinyasr_load") (param i32 i32 i32 i32 i32 i32) (result i32) (i32.const 1))
  (func (export "tinyasr_clock") (result i32) (i32.const 0))
  (func (export "tinyasr_session_new") (param i32 i32 i32 i32 i32 i32 i32) (result i32) (i32.const 1))
  (func (export "tinyasr_session_set_context") (param i32 i32 i32 i32 f32))
  (func (export "tinyasr_session_push") (param i32 i32 i32) (result i32) (i32.const 1024))
  (func (export "tinyasr_session_finish") (param i32) (result i32) (i32.const 2048))
  (func (export "tinyasr_session_free") (param i32)))
