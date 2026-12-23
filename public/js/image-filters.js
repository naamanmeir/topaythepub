(function () {
    function typeOf(name) {
        const extension = name.split('.').pop().toLowerCase();
        return extension === 'jpeg' ? 'jpg' : extension;
    }

    window.readImageFilters = function (prefix) {
        return {
            search: document.getElementById(prefix + 'Search').value,
            type: document.getElementById(prefix + 'Type').value,
            sort: document.getElementById(prefix + 'Sort').value
        };
    };

    window.filterAndSortImages = function (images, { search, type, sort }) {
        const term = search.trim().toLocaleLowerCase();
        const result = images.filter(image => image.name.toLocaleLowerCase().includes(term) &&
            (!type || typeOf(image.name) === type));
        if (sort === 'original') return result;
        const [field, direction] = sort.split('-');
        const sign = direction === 'desc' ? -1 : 1;
        const compareName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) ||
            a.path.localeCompare(b.path);
        result.sort((a, b) => {
            if (field === 'name') return sign * compareName(a, b);
            const left = field === 'date' ? a.modified : a.bytes;
            const right = field === 'date' ? b.modified : b.bytes;
            const leftValid = typeof left === 'number' && Number.isFinite(left);
            const rightValid = typeof right === 'number' && Number.isFinite(right);
            if (leftValid !== rightValid) return leftValid ? -1 : 1;
            if (leftValid && left !== right) return sign * (left - right);
            return compareName(a, b);
        });
        return result;
    };
}());
