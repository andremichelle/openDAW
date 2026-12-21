// Every box schema the TS side encodes (lib-box SchemaEncoding, fixture written by studio-adapters
// SchemaEncoding.test.ts) decodes to exactly the schema the forge generated into registry.rs.
use boxgraph::bytes::ByteReader;
use boxgraph::schema_codec::read_box_schema;
use studio_boxes::registry;

#[test]
fn encoded_schemas_decode_to_the_generated_registry() {
    let bytes = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/test-files/box-schemas.bin")).expect("fixture");
    let mut reader = ByteReader::new(&bytes);
    let count = reader.read_int().expect("count") as usize;
    let registry = registry();
    assert_eq!(count, registry.len(), "one encoded schema per registry entry");
    for _ in 0..count {
        let length = reader.read_int().expect("length") as usize;
        let encoded = reader.read_raw(length).expect("schema bytes");
        let mut schema_reader = ByteReader::new(&encoded);
        let (name, schema) = read_box_schema(&mut schema_reader).expect("decodes");
        assert!(schema_reader.is_empty(), "{name}: trailing bytes");
        assert_eq!(registry.get(&name), Some(&schema), "{name} decodes to its generated schema");
    }
    assert!(reader.is_empty(), "trailing bytes after the last schema");
}
