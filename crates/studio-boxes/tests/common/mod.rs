//! The generated registry plus the stock plugins' schemas, as the engine has them once the studio registered the
//! catalogue's copies (`box_schema_register`). Written by packages/studio/adapters/src/plugins/SchemaEncoding.test.ts.

use std::fs;
use std::path::Path;
use boxgraph::boxes::Registry;
use boxgraph::bytes::ByteReader;
use boxgraph::schema_codec::read_box_schema;
use studio_boxes::registry;

pub fn registry_with_plugins() -> Registry {
    let mut registry = registry();
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("test-files/plugin-schemas.bin");
    let bytes = fs::read(&path).unwrap_or_else(|error| panic!("read {path:?}: {error}"));
    let mut reader = ByteReader::new(&bytes);
    let count = reader.read_int().unwrap();
    for _ in 0..count {
        let length = reader.read_int().unwrap() as usize;
        let encoded = reader.read_raw(length).unwrap();
        let (name, schema) = read_box_schema(&mut ByteReader::new(&encoded)).expect("decode a plugin schema");
        assert!(registry.insert(name.clone(), schema).is_none(), "{name} is generated and a plugin");
    }
    registry
}
