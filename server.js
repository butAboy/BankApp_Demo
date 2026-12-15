
import http from 'http';
import fs from 'fs';
import fsPromises from 'fs/promises';
import { fileURLToPath } from 'node:url'
import path from 'path';
import dotenv from 'dotenv';


const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)


// Operations:
/**
 * See all acounts (admin only)
 * Create account (admin)
 * Delete account (admin)
 * Query account (admin)
 * See account transactions (user, admin) ✓
 * register account transaction (admin)
 *  • Debit
 *  • Credit
 * Check balance (user, admin) ✓
 * Deposit (user)  ✓
 * Withdraw (user) ✓
 * Transfer (user) 
 * Get account (user, admin)
 */


dotenv.config();
const PORT = process.env.PORT || 3000;

// load the database.json file into memory
let db;
const db_path = path.join(__dirname, 'database.json');

try {
    console.log(`Loading database from: ${db_path}`);
    db = JSON.parse(fs.readFileSync(db_path, 'utf8'));
    console.log('Database loaded successfully');
} catch (error) {
    if (error.code === 'ENOENT'){
        console.error(`Database file not found: "${path.basename(db_path)}" does not exist.`);
    }else if(error instanceof SyntaxError){
        console.error(`Database file "${path.basename(db_path)}" contains invalid JSON.`);
    }else{
        console.error('Error loading database:', error.message);
    }
    console.error('Exiting application due to database load failure');
    process.exit(1);
}

// create the routes object to map endpoints to their respective handlers
const routes = {
    // '/api/user/accounts': getAccounts,
    // '/api/user/accounts/:id': getAccountById,
    'GET-/api/accounts/:accountNo/transactions': getAccountTransactions,
    'GET-/api/accounts/:accountNo/balance': getAccountBalance,
    'GET-/': homepage,
    'POST-/api/accounts/:accountNo/deposit': makeDeposit,
    'POST-/api/accounts/:accountNo/withdraw': withdraw,
    'POST-/api/accounts/:accountNo/:otherAccNo/transfer': makeTransfer

    
}

// ***************** ROUTE HANDLERS ********************

/**
 * Get account balance for a specific user
 * @param {Object} req - The request object
 * @param {Object} res - The response object
 */
function getAccountBalance(req, res) {
    const accountNo = req.url.split('/')[3]; // Extract the account number from the URL
    const account = db.users.find(user => user.accountNumber === accountNo); // Find the account by account number
    let data = { message: 'Account not found' }; // Default response if account is not found
    if(account){
        data = {
            name: account.fullName,
            acct_no: account.accountNumber,
            balance: account.balance
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.write(JSON.stringify(data));
        res.end();
    }else{
        res.writeHead(404, {'Content-Type': 'application/json'})
        res.write(JSON.stringify(data));
        res.end();
    }
}


/**List account transactions */
function getAccountTransactions(req, res) {
    const accountNo = req.url.split('/')[3]; // Extract the account number from the URL
    const account = db.users.find(user => user.accountNumber === accountNo); // Find the account by account number
    let data = { message: 'Account not found' }; // Default response if account is not found
    if(account){
        data = {
            name: account.fullName,
            acct_no: account.accountNumber,
            transactions: account.transactions
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.write(JSON.stringify(data));
        res.end();
    }else{
        res.writeHead(404, {'Content-Type': 'application/json'})
        res.write(JSON.stringify(data));
        res.end();
    }
}

/**
 * Serve the homepage (index.html) for GET requests to '/'
 * @param {Object} req - The request object
 * @param {Object} res - The response object
 */
async function homepage(req, res){
    if(req.url === '/' && req.method === 'GET'){
        let filePath = path.join(__dirname, 'index.html')
        try{
            const rawData = await fsPromises.readFile(filePath)
            res.writeHead(200, {'Content-Type': 'text/html'})
            res.end(rawData)
        }catch(err){ 
            console.log(err)
            res.statusCode = 500
            res.end()
        }
    }else{
        error404(req, res)
    }
}


/**Makes a deposit to the bank account and saves to memory. */
function makeDeposit(req, res){
    const accountNo = req.url.split('/')[3]; // Extract the account number from the URL
    const account = db.users.find(user => user.accountNumber === accountNo);
    // console.log(account)

    let body = '';

    // Read the request body
    req.on('data', chunk=>{
        body += chunk
        console.log('Chunked body:',body)
    });

    req.on('end', async () =>{
        // 2. parse the request body
        let depositData;

        try{
            depositData = JSON.parse(body)
        }catch(error){
            res.writeHead(400, {'Content-Type': 'application/json'})
            res.end(JSON.stringify({message: 'Invalid JSON in request body'}))
            return
        }

        // 3. validate the account
        if(!account){
            res.writeHead(404, {'Content-Type': 'application/json'})
            res.end(JSON.stringify({message: 'Account not found'}))
            return
        }

        // validate the deposit amount
        const amount = Number(depositData.amount)
        // console.log(amount)
        if(!Number.isFinite(amount) || amount <=0){
            res.writeHead(404, {'Content-Type': 'application/json'})
            res.end(JSON.stringify({message: 'Invalid deposit amount'}))
            return
        }

        // 4. update the account and save the database
        const prevBalance = account.balance
        const prevTransactionCount = account.transactions.length

        try {
            account.balance += amount
            account.transactions.push({
                id: generateTranactionId(`${account.accountNumber}`),
                type: 'credit',
                amount: amount,
                description: depositData.desc || 'deposit',
                timestamp: new Date().toISOString()
            })
            
            await saveDatabase();
            let message = {
                message: 'Deposit successful',
                balance: account.balance
            }
            res.writeHead(200, {'Content-Type': 'application/json'})
            res.end(JSON.stringify(message))
            return

        } catch (error) {
            // Restore the in-memory state if saving to DB failed
            account.balance = prevBalance;
            account.transactions.length = prevTransactionCount
            console.log('Deposit failed', error)
            res.writeHead(500, {'Content-Type': 'application/json'})
            res.end(JSON.stringify({message: 'Could not complete the deposit'}))
            return
        }
    });
}

/**Makes a withdrawal from the bank account and saves to memory. */
function withdraw(req, res){
    const accountNo = req.url.split('/')[3]; // Extract the account number from the URL
    const account = db.users.find(user => user.accountNumber === accountNo);
    console.log(account)

    let body = '';

    // Read the request body
    req.on('data', chunk=>{
        body += chunk
    });

    req.on('end', async () =>{
        // 2. parse the request body
        let withdrawData;

        try{
            withdrawData = JSON.parse(body)
        }catch(error){
            res.writeHead(400, {'Content-Type': 'application/json'})
            res.end(JSON.stringify({message: 'Invalid JSON in request body'}))
            return
        }

        // 3. validate the account
        if(!account){
            res.writeHead(404, {'Content-Type': 'application/json'})
            res.end(JSON.stringify({message: 'Account not found'}))
            return
        }

        // validate the withdrawal amount
        const amount = Number(withdrawData.amount)
        // console.log(amount)
        if(!Number.isFinite(amount) || amount <=0){
            res.writeHead(404, {'Content-Type': 'application/json'})
            res.end(JSON.stringify({message: 'Invalid withdrawal amount'}))
            return
        }

        // 4. update the account and save the database
        const prevBalance = account.balance
        const prevTransactionCount = account.transactions.length

        try {
            account.balance -= amount
            account.transactions.push({
                id: generateTranactionId(`${account.accountNumber}`),
                type: 'debit',
                amount: amount,
                description: withdrawData.desc || 'Withdrawal',
                timestamp: new Date().toISOString()
            })
            
            await saveDatabase();
            let message = {
                message: 'Withdraw successful',
                balance: account.balance
            }
            res.writeHead(200, {'Content-Type': 'application/json'})
            res.end(JSON.stringify(message))
            return

        } catch (error) {
            // Restore the in-memory state if saving to DB failed
            account.balance = prevBalance;
            account.transactions.length = prevTransactionCount
            console.log('Deposit failed', error)
            res.writeHead(500, {'Content-Type': 'application/json'})
            res.end(JSON.stringify({message: 'Could not complete the transaction'}))
            return
        }
    });
}

function makeTransfer(req, res){

}
// ========================================================


// ***************** HELPER FUNCTIONS *********************
function getHandler(routeKey) {
    return routes[routeKey] || error404; // Return the handler for the routeKey or a 404 handler if not found
}

function error404(req, res) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.write('404 Not Found');
    res.end();
}

function generateTranactionId(accNo = '0000000000') {
    const prefix = 'txn'
    const timestamp = Date.now().toString(36); // Convert timestamp to base36 for compactness
    
    // Cryptographically generate random 4 bytes and convert to Hex string
    const randomArray = new Uint8Array(4); // Create a byte array of length 4
    crypto.getRandomValues(randomArray);
    const randomHexString = Array.from(randomArray, byte => byte.toString(16).padStart(2, '0')).join(''); // Convert each byte to hex and join)
 
    return `${prefix}_${accNo}_${timestamp}_${randomHexString}`; // Combine prefix, timestamp, and random hex string
}

/** Atomically save to the database */
async function saveDatabase() {
    // Generate a temporary file path
    const tempFilePath = db_path + '.tmp';
    console.log(`Saving database to temporary file: ${tempFilePath}`);

    try {
        const data = JSON.stringify(db, null, 2);
        // Write the database to the temporary file
        await fsPromises.writeFile(tempFilePath, data, 'utf8');
        // override db_path with the temporary file
        await fsPromises.rename(tempFilePath, db_path);

        console.log('Database written to file successfully');
    } catch (error) { //if error occurs while writing to tempfile
        // delete tempFile if it still exists
        await fsPromises.unlink(tempFilePath).catch(() =>{}) //ignore error if temp file doesn't exist

        console.error('Error saving database:', error.message);
        throw error // so that the caller knows that the save failed
    }
}

// =================================================================



// create server
const myServer = http.createServer((req, res) =>{
    // for dynamic routes e.g. /api/accounts/:accountNo/balance, we need to match the route pattern
    // let pattern = /\/api\/(?:admin|user)\/\w+\/[^\/]+\/(\w+\/?)+/;
    let pattern = /\/api\/\w+\/((\w+_\d+)|\d+)(\/\d+)?\/(\w+\/?)*/

    // the pattern can be of the form '/api/accounts/:accountNo/balance' OR
    // /api/accounts/:accountNo/:otherAccNo/transfer
    const match = req.url.match(pattern);
    if (match) {
        // let sub = /(\w+_\d+)/
        let sub = /(\d+)/
        // replace the unique id with ':accountNo' to match the route key
        const routeKey = `${req.method}-${req.url.replace(sub, ':accountNo')}`; 
        const handler = getHandler(routeKey);
        handler(req, res);
    }else{
        const routeKey = `${req.method}-${req.url}`
        const handler = getHandler(routeKey);
        handler(req, res);
    }
})



myServer.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

// console.log('Database loaded:', db);
// console.log(process.env)
// saveDatabase()
// db.users.push({ name: 'John Doe', email: 'john.doe@example.com' })
// console.log('Database after adding user:', db);
// console.log(db.users.find(user => user.id === 'usr_1001')) // Example: Find a user with a specific ID





// const myServer = http.createServer((req, res) => {
//     // console.log(req.headers['host'])    
//    if (req.url === '/db' && req.method === 'GET') {
//       res.writeHead(200, { 'Content-Type': 'application/json' });
//       res.write(JSON.stringify(db));
//       res.end();
//    }else if(req.url === '/db' && req.method === 'POST'){
//         let body = '';
//         req.on('data', chunk => {  
//             body += chunk.toString();
//         });
//         req.on('end', () => {
//             // Process the POST data
//             db.users.push(JSON.parse(body)); // push data to the database
//             saveDatabase()
//             .then(() => { // save db to file and return response
//                 res.writeHead(200, { 'Content-Type': 'application/json' });
//                 res.write(JSON.stringify({message: 'Database update successful'}));
//                 res.end();
//             }).catch(error =>{
//                     res.writeHead(500, {'Content-Type': 'application/json'});
//                     res.end(JSON.stringify({message: 'Database update failed', error: error.message}))
//             })
//         })
//    }else{
//         res.writeHead(404, { 'Content-Type': 'text/plain' });
//         res.write('404 Not Found');
//         res.end();
//    }
// });

// if (match) {
//         let sub = /(\w+_\d+)/
//         const routeKey = `${req.method}-${req.url.replace(sub, 'id')}`; // replace the unique id with 'id' to match the route key
//         if (routes[routeKey]) {
//             routes[routeKey](req, res); // call the route handler
//         } else {
//             res.writeHead(404, { 'Content-Type': 'text/plain' });
//             res.write('404 Not Found');
//             // res.write(req.url)
//             res.end();
//         }
//     }