//! A box schema as bytes (lib-box `SchemaEncoding`): the part of a schema the reader needs, the same subset the forge
//! writes into `registry.rs`. `name(string) + fields`, fields are `count(short)` then per field `key(short) + type`,
//! a type is `tag(byte)`, an object follows with its fields, an array with `length(int)` and its element type.

use alloc::boxed::Box;
use alloc::string::String;
use crate::bytes::{ByteError, ByteReader};
use crate::field::{FieldType, Schema};

const INT32: i8 = 0;
const FLOAT32: i8 = 1;
const BOOLEAN: i8 = 2;
const STRING: i8 = 3;
const BYTES: i8 = 4;
const POINTER: i8 = 5;
const HOOK: i8 = 6;
const OBJECT: i8 = 7;
const ARRAY: i8 = 8;

#[derive(Debug, PartialEq, Eq)]
pub enum SchemaError {
    Bytes(ByteError),
    UnknownTag(i8),
}

impl From<ByteError> for SchemaError {
    fn from(error: ByteError) -> Self {SchemaError::Bytes(error)}
}

pub fn read_box_schema(reader: &mut ByteReader) -> Result<(String, Schema), SchemaError> {
    let name = reader.read_string()?;
    Ok((name, read_fields(reader)?))
}

fn read_fields(reader: &mut ByteReader) -> Result<Schema, SchemaError> {
    let count = reader.read_short()? as u16;
    let mut schema = Schema::new();
    for _ in 0..count {
        let key = reader.read_short()? as u16;
        schema.insert(key, read_type(reader)?);
    }
    Ok(schema)
}

fn read_type(reader: &mut ByteReader) -> Result<FieldType, SchemaError> {
    Ok(match reader.read_byte()? {
        INT32 => FieldType::Int32,
        FLOAT32 => FieldType::Float32,
        BOOLEAN => FieldType::Boolean,
        STRING => FieldType::String,
        BYTES => FieldType::Bytes,
        POINTER => FieldType::Pointer,
        HOOK => FieldType::Hook,
        OBJECT => FieldType::Object(read_fields(reader)?),
        ARRAY => {
            let length = reader.read_int()? as usize;
            FieldType::Array {element: Box::new(read_type(reader)?), length}
        }
        tag => return Err(SchemaError::UnknownTag(tag))
    })
}
