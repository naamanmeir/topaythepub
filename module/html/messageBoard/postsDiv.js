const { escapeHtml } = require('./boardTools');
const { postImage } = require('../../utils/localImages');

exports.buildHtml = function (messageUi,posts) {  

    let html = ``;
    for (i = 0; i < posts.length; i++) {   
        let postValid = posts[i].post.replace(/</gi,'&#60;').replace(/>/gi,'&#62;');
     
        if(posts[i].user == 75){  // IF POST FROM CHATBOT
            html += `<div class="postDisplay chatbotPost" id="post${posts[i].postid}"><p>${postValid}</p></div>`;
            continue;
        }
        if(posts[i].user == 76){} // IF POST FROM PHOTOBOT
        if(posts[i].user == 77 && posts[i].img != null && posts[i].img != '' && posts[i].img != '0'){
            const imageUrl = postImage(posts[i]);
            if (imageUrl) html += `<div class="postDisplay systemPost" id="postImg${posts[i].postid}">
            <button type="button" class="postDisplayImg" aria-label="${escapeHtml(messageUi.boardOpenImage)}"><img src="${imageUrl}" alt=""></button></div>`;
        };
        if(posts[i].user == 77 && posts[i].post != null && posts[i].post != ''){
            html += `<div class="postDisplay systemPost" id="post${posts[i].postid}"><p>${postValid}</p></div>`;            
        };
        if(posts[i].user == 77){continue;};// IF POST FROM SYSTEM
        
        let pinClass = '';
        if(posts[i].pin == 1){
            pinClass = 'postPind';
        }
        if(posts[i].img != 0){
            const imageUrl = postImage(posts[i]);
            if(imageUrl){
                html += `<div class="postDisplay" id="postImg${posts[i].postid}">
                <button type="button" class="postDisplayImg" aria-label="${escapeHtml(messageUi.boardOpenImage)}"><img src="${imageUrl}" alt=""></button></div>`
            };
        };
        if(posts[i].post==''){continue;};
        if(i%2==0){
            html += `<div class="postDisplay evenPost ${pinClass}" id="post${posts[i].postid}"><p>${postValid}</p></div>`
        }else{
            html += `<div class="postDisplay oddPost ${pinClass}" id="post${posts[i].postid}"><p>${postValid}</p></div>`
        };
    };    
    return html;
    };    
