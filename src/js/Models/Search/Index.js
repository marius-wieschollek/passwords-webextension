import ErrorManager from "@js/Manager/ErrorManager";

export default class Index {

    constructor(indexer) {
        this._indexer = indexer;
        this._index = new Map();
    }

    /**
     *
     * @returns {IndexEntry[]}
     */
    getAll() {
        return Array.from(this._index.values());
    }

    /**
     *
     * @param {AbstractModel} item
     */
    add(item) {
        let index = this._indexer.indexItem(item);
        this._index.set(item.getId(), index);
    }

    /**
     *
     * @param {String} id
     */
    remove(id) {
        this._index.delete(id);
    }

    /**
     *
     * @param {AbstractModel} item
     */
    update(item) {
        this.add(item);
    }
}