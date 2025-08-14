// Use the MariaDB Node.js Connector
import * as global from './global';
import { pool } from './environment-variables';
import * as mysql from 'mysql2/promise';
import { dbContext } from './db-context';

export interface QueryInfo {
    tableName:string,
    query:string
}

export interface OrderedQuery {
    //Will upsert before everything else
    //Currently being used to remove foreign keys tied to question, before the question is deleted
    priorityUpsert:QueryInfo[],
    upsertQueries:QueryInfo[],
    deleteQueries:QueryInfo[],
    //Currently used for table queries that need to link to themselves under a different record
    lastPriorityUpsert:string
  }

export function createOrderedQuery(){
    let orderedQuery:OrderedQuery = {
        priorityUpsert: [],
        upsertQueries: [],
        lastPriorityUpsert: "",
        deleteQueries: []
    };
    return orderedQuery;
}

interface SQLColumn {
    name: string,
    value: any
}

interface DeleteCondition {
  columnName: string,
  columnValue: string
}

interface ConnectLastInsert {
    fieldName: string,
    variableName: string
}

enum WhereConditionType {
    AND = "AND",
    OR = "OR"
}

interface WhereCondition {
    columnName: string,
    operator: string,
    columnValue: any,
    whereConditionType?:WhereConditionType,
    preventStringQuotes?: boolean
}


//If an object was created on the client side, we can assign a temp id (random string) so that other object's foreign keys 
//can reference it. On insert, if a temp ID is being used, set the id to null (sql will assign new ID to null), and name a variable
//after the tempID with its value being the ID that was just inserted so that foreign keys can be linked.
//RETURNED QUERY MUST BE ADDED IMMEDIETLY AFTER THE INSERT IS DONE!!!
function handleTempId(id:any,debug?:boolean){
    let tempIdQuery = "";
    if (id){
        //If ID is a temp ID (not a auto increment number, or sql_variable)
        if (isNaN(parseInt(id)) && id.charAt(0) != "@"){
            tempIdQuery = ` \nSET @${id} = LAST_INSERT_ID(); \n`;
        }
        else{
            if (debug){
                //console.log("DID NOT CHANGE ID");
            }
        }
    }
    return tempIdQuery;
}


//Select sql 
//If you expect an array returned, even with only one record, set forceArray to true
function selectQuery(query:string,returnArray:boolean){
    return new Promise((resolve,reject)=>{
        executeQuery(query,returnArray).then((results:any)=>{

            if (typeof results == "object"){
                global.snakeToCamelObj(results);
            }
            else if (Array.isArray(results)){
                global.snakeToCamelObjArray(results);
            }
            resolve(results);
        }).catch(err=>{
            reject(err);
        })
    })
    
}

async function executeQuery(query: string, returnArray?: boolean): Promise<any> {

    const context = dbContext.getStore();
    let conn;
    
    try {
        conn = context?.conn ?? await pool.getConnection();
    } catch (err) {
        console.error('Failed to get database connection:', err);
        throw new Error('Database connection failed');
    }

    if (!query || query.trim() === '') {
        console.log('empty query');
        return [];
    }

    try {
        // Split the query by semicolons to handle multiple statements
        const statements = query.split(';').filter(stmt => stmt.trim() !== '');
        
        let result;
        for (const statement of statements) {
            const trimmedStatement = statement.trim();
            if (trimmedStatement) {
                const [stmtResult] = await conn.query(trimmedStatement);
                result = stmtResult; // Keep the last result
            }
        }

        if (returnArray != null) {
            if (returnArray === true && !Array.isArray(result)) {
                return [result];
            }

            if (returnArray === false && Array.isArray(result)) {
                return result.length > 0 ? result[0] : null;
            }
        }

        return result;
    } catch (err) {
        console.error('Error running query:', err);
        console.error('Query that failed:', query);
        throw err;
    } finally {
        if (!context && conn) {
            try {
                conn.release(); // only release if we created the connection
            } catch (releaseErr) {
                console.error('Error releasing connection:', releaseErr);
            }
        }
    }
}

//A quick way to execute a delete
function dynamicDelete(tableName:string, deleteConditions:DeleteCondition[]){
    return new Promise(async(resolve,reject)=>{
        let query = "DELETE FROM " + tableName + " WHERE ";
        for (var i = 0; i < deleteConditions.length; i++){
            if (i > 0){
                query += " OR ";
            }

            let value = deleteConditions[i].columnValue;
            if (typeof value === 'string'){
                value = mysql.escape(value);
            }

            query += global.camelToSnake(deleteConditions[i].columnName) + " = " + value + " ";
        }

        executeQuery(query).then((result)=>{
            resolve(result);
        }).catch(err=>{
            reject(err);
        })
    });

}



//CALL FROM generateUpsertQuery(), NO WHERE ELSE.
//Both our insert, and update/insert functions have to generate code to insert a dynamic variable. 
//This was created to prevent duplicate code
function generateInsertQuery(tableName:string, sqlColumns:SQLColumn[]){
    let query = "";
    
    if (sqlColumns.length > 0){
        query += "\n\nINSERT INTO " + tableName + " (";
        for (let i = 0; i < sqlColumns.length; i++){
            query += sqlColumns[i].name;
            if (i != sqlColumns.length - 1){
                query += ", ";
            }
        }
        query += ")\nVALUES(";
        for (let i = 0; i < sqlColumns.length; i++){
    
            let value = determineValue(sqlColumns[i].value,false);
    
            query += value;
            if (i != sqlColumns.length - 1){
                query += ", ";
            }
            else{
                query += ")\n"
            }
        }
    }
    

    return query;
}


function generateUpsertQuery(tableName:string,sqlColumns:SQLColumn[], obj:any, debug:boolean = false){

    let query:string = "";

    //Check if the object has a temp id
    let tempIdQuery = "";
    if (debug){
        console.log("temp id query",tempIdQuery)
    }
    for (let i = 0; i < sqlColumns.length; i++){

        if (sqlColumns[i].name == "id"){
            tempIdQuery = handleTempId(sqlColumns[i].value);

             //If we had a tempIdQuery generated, that means the ID needs to be set to null before inserting
            if (tempIdQuery != ""){
                sqlColumns[i].value = null;
                if (debug){
                    console.log("value was set to null");

                }
            }
        }
        //Handle foreign keys by adding a "@" to the beginning of the string, making it reference an sql variable
        else if (typeof sqlColumns[i].value === "string" && sqlColumns[i].value.startsWith("temp_id")){
            sqlColumns[i].value = "@" + sqlColumns[i].value;
            obj[sqlColumns[i].name] = "@" + obj[sqlColumns[i].name];
        }
    }

    query += generateInsertQuery(tableName, sqlColumns) ;

    query += " ON DUPLICATE KEY UPDATE "
    for (let i = 0; i < sqlColumns.length; i++){

        let value = null
        if (sqlColumns[i].name == "id"){
            value = "LAST_INSERT_ID(id)";
        }
        else{
            value = determineValue(sqlColumns[i].value,false);
        }

        query += sqlColumns[i].name + " = " + value;
        if (i != sqlColumns.length - 1){
            query += ", ";
        }
    }

    query += ";"
    query += tempIdQuery;

    //console.log(query);
    return query;
}

//Used by insert/update functions to determine what a columns value should be
//It could be an insert id, an escaped string, etc
//ForceToNumber will force string to be a number, or null if NAN
export function determineValue(colVal:any,forceToNumber:boolean){

    let value = null;

    //If column is undefined, set the value to null
    value = colVal == undefined ? null : colVal;

    //If ForceToNumber, convert colVal to a number
    if (forceToNumber){
        colVal = Number(colVal);
        if (isNaN(Number(colVal))){
            value = null;
        }
        else{
            value = colVal;
        }
    }
    else if (typeof value === "string" && value.charAt(0) != "@"){
        value = mysql.escape(colVal);

    }
    return value;
}

function concatWhereConditionsToQuery(query:string,whereConditions:WhereCondition[]){
    for (let i = 0; i < whereConditions.length; i++){
        let whereCondition:WhereCondition = whereConditions[i];

        //Add WHERE on first item 
        if (i == 0){
            query += i == 0 ? " WHERE " : "";
        }
        //Add an OR/AND if we aren't on the first condition
        else{
            //If OR/AND wasn't specified, default to AND
            let whereConditionType:WhereConditionType = whereCondition.whereConditionType ? whereCondition.whereConditionType : WhereConditionType.AND;
            query += ` ${whereConditionType} `;
        }

        let columnValue = typeof whereCondition.columnValue == "string" && whereCondition.preventStringQuotes != true ? `'${whereCondition.columnValue}'` : whereCondition.columnValue;

        query += ` ${whereCondition.columnName} ${whereCondition.operator} ${columnValue} `;

        
    }
    return query;
}



export {selectQuery,SQLColumn,generateUpsertQuery,concatWhereConditionsToQuery,WhereConditionType,WhereCondition,ConnectLastInsert,pool,executeQuery,dynamicDelete,DeleteCondition};

