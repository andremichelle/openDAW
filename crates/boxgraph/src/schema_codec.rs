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

// the bounds of lib-box SchemaValidation, a schema beyond them is no schema the host registers
const MAX_DEPTH: u32 = 16;
const MAX_ELEMENTS: i32 = 1 << 16;
const MAX_CELLS: u64 = 1 << 20;

#[derive(Debug, PartialEq, Eq)]
pub enum SchemaError {
    Bytes(ByteError),
    UnknownTag(i8),
    TooDeep,
    BadLength(i32),
    TooManyValues,
}

impl From<ByteError> for SchemaError {
    fn from(error: ByteError) -> Self {SchemaError::Bytes(error)}
}

pub fn read_box_schema(reader: &mut ByteReader) -> Result<(String, Schema), SchemaError> {
    let name = reader.read_string()?;
    Ok((name, read_fields(reader, 0)?.0))
}

// a schema with the number of values it holds, an array counts its length times its element
fn read_fields(reader: &mut ByteReader, depth: u32) -> Result<(Schema, u64), SchemaError> {
    let count = reader.read_short()? as u16;
    let mut schema = Schema::new();
    let mut cells: u64 = 0;
    for _ in 0..count {
        let key = reader.read_short()? as u16;
        let (field, field_cells) = read_type(reader, depth)?;
        cells = cells.saturating_add(field_cells);
        if cells > MAX_CELLS {return Err(SchemaError::TooManyValues);}
        schema.insert(key, field);
    }
    Ok((schema, cells))
}

fn read_type(reader: &mut ByteReader, depth: u32) -> Result<(FieldType, u64), SchemaError> {
    if depth > MAX_DEPTH {return Err(SchemaError::TooDeep);}
    Ok(match reader.read_byte()? {
        INT32 => (FieldType::Int32, 1),
        FLOAT32 => (FieldType::Float32, 1),
        BOOLEAN => (FieldType::Boolean, 1),
        STRING => (FieldType::String, 1),
        BYTES => (FieldType::Bytes, 1),
        POINTER => (FieldType::Pointer, 1),
        HOOK => (FieldType::Hook, 1),
        OBJECT => {
            let (fields, cells) = read_fields(reader, depth + 1)?;
            (FieldType::Object(fields), cells)
        }
        ARRAY => {
            let length = reader.read_int()?;
            if !(0..=MAX_ELEMENTS).contains(&length) {return Err(SchemaError::BadLength(length));}
            let (element, cells) = read_type(reader, depth + 1)?;
            let total = cells.saturating_mul(length as u64);
            if total > MAX_CELLS {return Err(SchemaError::TooManyValues);}
            (FieldType::Array {element: Box::new(element), length: length as usize}, total)
        }
        tag => return Err(SchemaError::UnknownTag(tag))
    })
}

#[cfg(test)]
mod bounds {
    use super::*;
    use alloc::vec::Vec;

    fn schema(types: &[u8]) -> Vec<u8> {
        let mut bytes = Vec::new();
        bytes.extend_from_slice(&1i32.to_be_bytes());
        bytes.extend_from_slice(&(b'x' as u16).to_be_bytes());
        bytes.extend_from_slice(&1i16.to_be_bytes());
        bytes.extend_from_slice(&1i16.to_be_bytes());
        bytes.extend_from_slice(types);
        bytes
    }

    #[test]
    fn refuses_a_negative_or_huge_array() {
        let mut negative = vec![ARRAY as u8];
        negative.extend_from_slice(&(-1i32).to_be_bytes());
        negative.push(BOOLEAN as u8);
        assert_eq!(read_box_schema(&mut ByteReader::new(&schema(&negative))), Err(SchemaError::BadLength(-1)));
        let mut huge = vec![ARRAY as u8];
        huge.extend_from_slice(&(1i32 << 30).to_be_bytes());
        huge.push(BOOLEAN as u8);
        assert_eq!(read_box_schema(&mut ByteReader::new(&schema(&huge))), Err(SchemaError::BadLength(1 << 30)));
    }

    #[test]
    fn refuses_nesting_deeper_than_lib_box_allows() {
        let mut deep = Vec::new();
        for _ in 0..40 {
            deep.push(ARRAY as u8);
            deep.extend_from_slice(&1i32.to_be_bytes());
        }
        deep.push(BOOLEAN as u8);
        assert_eq!(read_box_schema(&mut ByteReader::new(&schema(&deep))), Err(SchemaError::TooDeep));
    }

    #[test]
    fn refuses_more_values_than_lib_box_allows() {
        let mut nested = Vec::new();
        for _ in 0..2 {
            nested.push(ARRAY as u8);
            nested.extend_from_slice(&(1i32 << 16).to_be_bytes());
        }
        nested.push(BOOLEAN as u8);
        assert_eq!(read_box_schema(&mut ByteReader::new(&schema(&nested))), Err(SchemaError::TooManyValues));
        let mut largest = vec![ARRAY as u8];
        largest.extend_from_slice(&(1i32 << 4).to_be_bytes());
        largest.push(ARRAY as u8);
        largest.extend_from_slice(&(1i32 << 16).to_be_bytes());
        largest.push(BOOLEAN as u8);
        assert!(read_box_schema(&mut ByteReader::new(&schema(&largest))).is_ok());
    }
}
