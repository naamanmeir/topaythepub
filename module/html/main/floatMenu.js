exports.buildHtml = function (message) {    
    let html = ``;    
    html +=
        `
        <div class="floatMenuDiv">
            <button type="button" id="openMessageBoard" class="openMessageBoard" onclick="callMessageBoard()">${message.floatMenuButton}</button>
        </div>      
    `;
    return html;
    };    