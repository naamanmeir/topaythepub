exports.buildHtml = function (message) {    
    let html = ``;    
    html +=
        `    
        <div class="topMenuDiv">
            <div id="conIndic" class="connectionIndic conOk"></div>
            <button type="button" data-sound-toggle></button>
            <button type="button" id="userPageButton" class="userPageHidden"></button>
            <div id="userIndic" class="userIndicInsert"></div>
        </div>
    `;
    return html;
    };    
