exports.buildHtml = function (message, personal = false) {
    let html = ``;    
    html +=
        `    
        <div class="topMenuDiv">
            <div id="conIndic" class="connectionIndic conOk"></div>
            <button type="button" id="userPageButton"${personal ? ' data-text="accountPage"' : ' class="userPageHidden"'}></button>
            <div id="userIndic" class="userIndicInsert">${personal ? '<button type="button" id="balance" class="indicHint logged personal-game-launcher" disabled></button><div id="balanceGameScores" hidden></div>' : ''}</div>
        </div>
    `;
    return html;
    };    
