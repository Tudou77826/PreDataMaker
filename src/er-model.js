// @ts-check
'use strict';

/**
 * @typedef {Object} Field
 * @property {string} name
 * @property {string} type - PostgreSQL type (lowercase)
 * @property {boolean} [pk=false]
 * @property {string|null} [fk=null] - "entity.field" reference
 * @property {boolean} [nullable=true]
 * @property {boolean} [unique=false]
 * @property {*} [default=null] - SQL default expression
 * @property {string} [comment='']
 * @property {string[]} [enumValues=[]]
 * @property {Object} [constraints={}] - { maxLength, precision, scale, min, max }
 */

/**
 * @typedef {Object} Entity
 * @property {string} name - Table name
 * @property {string} [schema='public']
 * @property {Field[]} fields
 * @property {string} [comment='']
 * @property {number} [rowCount=5]
 */

/**
 * @typedef {Object} RelationEndpoint
 * @property {string} entity
 * @property {string} field
 */

/**
 * @typedef {Object} Relationship
 * @property {string} name
 * @property {'1:1'|'1:N'|'N:N'} type
 * @property {RelationEndpoint} from
 * @property {RelationEndpoint} to
 * @property {string|null} [junctionTable=null] - For N:N
 */

/**
 * @typedef {Object} ParsedModel
 * @property {Map<string, Entity>} entities
 * @property {Relationship[]} relationships
 */

function createField(overrides = {}) {
  return {
    name: '',
    type: 'varchar',
    pk: false,
    fk: null,
    nullable: true,
    unique: false,
    default: null,
    comment: '',
    enumValues: [],
    constraints: {},
    ...overrides,
  };
}

function createEntity(overrides = {}) {
  return {
    name: '',
    schema: 'public',
    fields: [],
    comment: '',
    rowCount: 5,
    ...overrides,
  };
}

module.exports = { createField, createEntity };
